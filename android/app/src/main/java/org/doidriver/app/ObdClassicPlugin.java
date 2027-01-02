package org.doidriver.app;

import android.bluetooth.*;
import android.Manifest;
import android.os.Build;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.*;
import java.util.UUID;
import java.util.concurrent.*;

@CapacitorPlugin(name="ObdClassic", permissions={
    @Permission(alias="connect",strings={Manifest.permission.BLUETOOTH_CONNECT})
})
public class ObdClassicPlugin extends Plugin {
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private volatile BluetoothSocket socket;
    private final ScheduledExecutorService timer=Executors.newSingleThreadScheduledExecutor();
    private BluetoothAdapter adapter(){
        return getContext().getSystemService(BluetoothManager.class).getAdapter();
    }
    @PluginMethod public void devices(PluginCall call){
        if(Build.VERSION.SDK_INT>=31 && getPermissionState("connect")!=PermissionState.GRANTED){
            requestPermissionForAlias("connect",call,"afterGrant");
        }else afterGrant(call);
    }
    @PermissionCallback private void afterGrant(PluginCall call){
        try{
            BluetoothAdapter a=adapter();
            if(a==null || !a.isEnabled())throw new IOException();
            JSArray list=new JSArray();
            for(BluetoothDevice d:a.getBondedDevices()){
                if(d.getType()==BluetoothDevice.DEVICE_TYPE_LE)continue;
                JSObject row=new JSObject();
                row.put("id",d.getAddress());row.put("name",d.getName());
                list.put(row);
            }
            JSObject result=new JSObject();result.put("list",list);call.resolve(result);
        }catch(Exception e){call.reject("bluetooth");}
    }
    private static void closeSocket(BluetoothSocket s){
        if(s!=null)try{s.close();}catch(IOException ignored){}
    }
    @PluginMethod public void open(PluginCall call){
        io.execute(()->{
            BluetoothSocket s=null;
            try{
                closeSocket(socket);
                BluetoothDevice d=adapter().getRemoteDevice(call.getString("id"));
                if(d.getBondState()!=BluetoothDevice.BOND_BONDED)throw new IOException();
                s=d.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805f9b34fb"));
                socket=s;
                final BluetoothSocket active=s;
                ScheduledFuture<?> timeout=timer.schedule(()->closeSocket(active),12,TimeUnit.SECONDS);
                try{s.connect();}finally{timeout.cancel(false);}
                call.resolve();
            }catch(Exception e){closeSocket(s);call.reject("bluetooth");}
        });
    }
    @PluginMethod public void query(PluginCall call){
        String cmd=call.getString("cmd","");
        if(!cmd.matches("AT(Z|E0|L0|H0|H1|SP0|DPN|SH7E1|SH7DF)|01[0-9A-F]{2}|221E1C")){call.reject("unsupported");return;}
        io.execute(()->{
            BluetoothSocket s=socket;
            ScheduledFuture<?> timeout=timer.schedule(()->closeSocket(s),12,TimeUnit.SECONDS);
            try{
                s.getOutputStream().write((cmd+"\r").getBytes("US-ASCII"));
                InputStream in=s.getInputStream();
                StringBuilder reply=new StringBuilder();
                for(int n=0;n<4096;n++){
                    int ch=in.read();
                    if(ch<0)break;
                    if(ch=='>'){
                        JSObject result=new JSObject();result.put("reply",reply.toString());call.resolve(result);return;
                    }
                    reply.append((char)ch);
                }
                throw new IOException();
            }catch(Exception e){closeSocket(s);call.reject("bluetooth");}
            finally{timeout.cancel(false);}
        });
    }
    @PluginMethod public void disconnect(PluginCall call){closeSocket(socket);socket=null;call.resolve();}
    @Override protected void handleOnDestroy(){closeSocket(socket);timer.shutdownNow();io.shutdownNow();}
}
