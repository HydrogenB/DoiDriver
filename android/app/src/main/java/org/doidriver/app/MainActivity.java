package org.doidriver.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ObdClassicPlugin.class);
        registerPlugin(ObdPlugin.class);
        registerPlugin(RecorderPlugin.class);
        registerPlugin(UpdatePlugin.class);
        super.onCreate(savedInstanceState);
    }
    @Override
    public void onResume() {
        super.onResume();
        UpdateFinishedReceiver.onAppVisible(this);
    }
}
