package org.doidriver.app

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGattCharacteristic as Gatt
import android.bluetooth.BluetoothManager
import android.content.Context
import com.capacitorjs.community.plugins.bluetoothle.CallbackResponse
import com.capacitorjs.community.plugins.bluetoothle.Device
import com.capacitorjs.community.plugins.bluetoothle.bytesToString
import com.capacitorjs.community.plugins.bluetoothle.stringToBytes
import java.io.Closeable
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit.SECONDS

// A single worker owns each transport. Only cancellation and timeouts close it externally.
internal interface ObdTransport : Closeable {
    fun connect()
    fun query(command: String): String

    companion object {
        fun create(app: Context, kind: String, address: String): ObdTransport {
            val adapter = app.getSystemService(BluetoothManager::class.java).adapter ?: throw IOException()
            return if (kind == "classic") Classic(adapter.getRemoteDevice(address))
                else LowEnergy(app, adapter, address)
        }
    }
}

@SuppressLint("MissingPermission")
private class Classic(device: BluetoothDevice) : ObdTransport {
    private val socket = device.run {
        if (bondState != BluetoothDevice.BOND_BONDED) throw IOException()
        createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805f9b34fb"))
    }
    private val timer = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
    private fun <T> timed(seconds: Long = 12, block: () -> T): T {
        val timeout = timer.schedule({ runCatching { socket.close() }; Unit }, seconds, SECONDS)
        return try { block() } finally { timeout.cancel(false) }
    }
    override fun connect() = timed { socket.connect() }
    override fun query(command: String) = timed(if (command=="0100") 20L else 12L) {
        socket.outputStream.write((command + "\r").toByteArray(Charsets.US_ASCII))
        val input = socket.inputStream
        val reply = StringBuilder()
        while (reply.length < 4096) {
            val ch = input.read()
            if (ch < 0) break
            if (ch == '>'.code) return@timed reply.toString()
            reply.append(ch.toChar())
        }
        throw IOException()
    }
    override fun close() {
        timer.shutdownNow()
        runCatching { socket.close() }
    }
}

private class LowEnergy(app: Context, adapter: BluetoothAdapter, address: String) : ObdTransport {
    private val chunks = ArrayBlockingQueue<String>(256)
    private val device = Device(app,adapter,address) { lost() }
    private lateinit var service: UUID
    private lateinit var tx: Gatt
    private fun lost() {
        chunks.clear()
        chunks.offer("")
    }
    private fun await(start: ((CallbackResponse) -> Unit) -> Unit) {
        val result = ArrayBlockingQueue<Boolean>(1)
        start { result.offer(it.success) }
        if (result.poll(13,SECONDS) != true) throw IOException()
    }
    override fun connect() {
        await { device.connect(12000L,false,it) }
        val ids = listOf("fff0","ffe0","ffb0","18f0").map { "0000$it-0000-1000-8000-00805f9b34fb" } +
            "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
        for (s in device.getServices()) {
            if (s.uuid.toString() !in ids) continue
            val rx = s.characteristics.firstOrNull {
                it.properties and (Gatt.PROPERTY_NOTIFY or Gatt.PROPERTY_INDICATE) != 0
            } ?: continue
            tx = s.characteristics.firstOrNull {
                it.properties and (Gatt.PROPERTY_WRITE or Gatt.PROPERTY_WRITE_NO_RESPONSE) != 0
            } ?: continue
            service = s.uuid
            await { done ->
                device.setNotifications(service,rx.uuid,true,{ result ->
                    if (!result.success) lost()
                    else if (result.value.isNotEmpty() &&
                        !chunks.offer(String(stringToBytes(result.value),Charsets.US_ASCII))) lost()
                },12000L,done)
            }
            return
        }
        throw IOException("unsupported")
    }
    override fun query(command: String): String {
        val mode = if (tx.properties and Gatt.PROPERTY_WRITE != 0) Gatt.WRITE_TYPE_DEFAULT
                   else Gatt.WRITE_TYPE_NO_RESPONSE
        val end = System.nanoTime() + SECONDS.toNanos(if (command=="0100") 20L else 12L)
        await { device.write(service,tx.uuid,bytesToString((command+"\r").toByteArray()),mode,12000L,it) }
        val reply = StringBuilder()
        while (reply.length < 4096) {
            val data = chunks.poll(end-System.nanoTime(),java.util.concurrent.TimeUnit.NANOSECONDS)
            if (data.isNullOrEmpty() || reply.length+data.length>4096) throw IOException()
            reply.append(data)
            if ('>' in data) return reply.toString().substringBefore('>')
        }
        throw IOException()
    }
    override fun close() {
        lost()
        device.close("OBD disconnected")
    }
}
