package org.doidriver.app;

import android.bluetooth.*;
import android.Manifest;
import android.os.Build;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.*;

@CapacitorPlugin(name="ObdClassic", permissions={
    @Permission(alias="connect",strings={Manifest.permission.BLUETOOTH_CONNECT})
})
public class ObdClassicPlugin extends Plugin {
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
}
