package local.desktophub.office;

import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothA2dp;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothProfile;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.InputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Set;

public final class Hub extends Activity {
    private static final String TAG = "DesktopHubOffice";
    private static final String TARGET_HOST = "127.0.0.1:8789";
    private static final String TARGET_URL = "http://" + TARGET_HOST + "/";
    private static final String AUDIO_STREAM_URL = TARGET_URL + "api/audio/stream";

    private static final String PREFS_BT = "hub_bt";
    private static final String KEY_BT_MAC = "last_bt_mac";
    private static final String KEY_BT_NAME = "last_bt_name";
    private static final long AUTO_RECONNECT_INTERVAL_MS = 20000L;
    private static final long SILENCE_STANDBY_MS = 2500L;

    private WebView web;
    private AudioManager audioManager;
    private AudioDeviceCallback audioDeviceCallback;
    private BluetoothAdapter btAdapter;
    private volatile BluetoothA2dp a2dpProxy;
    private volatile boolean a2dpConnectSupported = true;
    private volatile boolean reconnectingBt = false;
    private final AudioStreamer audioStreamer = new AudioStreamer();
    private volatile boolean userMuted = false;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private final Runnable retryLoad = new Runnable() {
        @Override
        public void run() {
            if (!isFinishing() && web != null) {
                web.loadUrl(TARGET_URL);
            }
        }
    };

    private final Runnable btReconnectTick = new Runnable() {
        @Override
        public void run() {
            if (isFinishing()) return;
            try {
                if (!userMuted && findBluetoothOutputName().isEmpty()) {
                    tryReconnectLastBluetooth(false);
                }
            } finally {
                handler.postDelayed(this, AUTO_RECONNECT_INTERVAL_MS);
            }
        }
    };

    private final BluetoothProfile.ServiceListener a2dpListener = new BluetoothProfile.ServiceListener() {
        @Override
        public void onServiceConnected(int profile, BluetoothProfile proxy) {
            if (profile == BluetoothProfile.A2DP && proxy instanceof BluetoothA2dp) {
                a2dpProxy = (BluetoothA2dp) proxy;
                rememberConnectedA2dp();
                syncAutoAudio(false);
                if (!userMuted && findBluetoothOutputName().isEmpty()) {
                    tryReconnectLastBluetooth(false);
                }
            }
        }

        @Override
        public void onServiceDisconnected(int profile) {
            if (profile == BluetoothProfile.A2DP) {
                a2dpProxy = null;
            }
        }
    };

    private static String jsonEsc(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\' || c == '"') {
                sb.append('\\').append(c);
            } else if (c == '\n') {
                sb.append("\\n");
            } else if (c == '\r') {
                sb.append("\\r");
            } else if (c >= 0x20) {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    private SharedPreferences btPrefs() {
        return getSharedPreferences(PREFS_BT, MODE_PRIVATE);
    }

    private void saveLastBluetooth(String mac, String name) {
        if (mac == null || mac.isEmpty()) return;
        btPrefs().edit()
                .putString(KEY_BT_MAC, mac)
                .putString(KEY_BT_NAME, name != null ? name : "")
                .apply();
    }

    private void rememberConnectedA2dp() {
        BluetoothA2dp proxy = a2dpProxy;
        if (proxy == null) return;
        try {
            List<BluetoothDevice> connected = proxy.getConnectedDevices();
            if (connected != null && !connected.isEmpty()) {
                BluetoothDevice dev = connected.get(0);
                if (dev != null && dev.getAddress() != null) {
                    saveLastBluetooth(dev.getAddress(), dev.getName());
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private BluetoothDevice findTargetBondedHeadset() {
        BluetoothAdapter adapter = btAdapter;
        if (adapter == null) return null;
        try {
            if (!adapter.isEnabled()) return null;
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded == null || bonded.isEmpty()) return null;

            String savedMac = btPrefs().getString(KEY_BT_MAC, "");
            if (savedMac != null && !savedMac.isEmpty()) {
                for (BluetoothDevice d : bonded) {
                    if (savedMac.equalsIgnoreCase(d.getAddress())) {
                        return d;
                    }
                }
            }

            // Fallback: pick first bonded audio headset/headphone device
            for (BluetoothDevice d : bonded) {
                BluetoothClass cls = d.getBluetoothClass();
                if (cls != null && cls.getMajorDeviceClass() == BluetoothClass.Device.Major.AUDIO_VIDEO) {
                    saveLastBluetooth(d.getAddress(), d.getName());
                    return d;
                }
            }
            // Last fallback: single bonded device
            if (bonded.size() == 1) {
                BluetoothDevice only = bonded.iterator().next();
                saveLastBluetooth(only.getAddress(), only.getName());
                return only;
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private String getSavedBtName() {
        String name = btPrefs().getString(KEY_BT_NAME, "");
        if (name != null && !name.isEmpty()) return name;
        BluetoothDevice d = findTargetBondedHeadset();
        if (d != null) {
            try {
                if (d.getName() != null) return d.getName();
            } catch (Throwable ignored) {
            }
        }
        return "";
    }

    private boolean invokeA2dpConnect(BluetoothA2dp proxy, BluetoothDevice dev) {
        try {
            Method m = BluetoothA2dp.class.getMethod("connect", BluetoothDevice.class);
            Object res = m.invoke(proxy, dev);
            Log.i(TAG, "A2DP connect(" + dev.getName() + ") -> " + res);
            return Boolean.TRUE.equals(res);
        } catch (Throwable t) {
            Log.w(TAG, "A2DP connect reflection failed: " + t);
            a2dpConnectSupported = false;
            return false;
        }
    }

    private boolean tryReconnectLastBluetooth(final boolean openSettingsOnFail) {
        final BluetoothA2dp proxy = a2dpProxy;
        final BluetoothDevice target = findTargetBondedHeadset();
        if (proxy == null || target == null || !a2dpConnectSupported) {
            if (openSettingsOnFail) {
                openBluetoothSettings();
            }
            return false;
        }
        if (reconnectingBt) return true;
        reconnectingBt = true;
        pushAudioState();
        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean ok = false;
                try {
                    int state = proxy.getConnectionState(target);
                    if (state == BluetoothProfile.STATE_CONNECTED || state == BluetoothProfile.STATE_CONNECTING) {
                        ok = true;
                    } else {
                        ok = invokeA2dpConnect(proxy, target);
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "Reconnect BT error: " + t);
                } finally {
                    handler.postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            reconnectingBt = false;
                            pushAudioState();
                        }
                    }, 3500);
                }
                if (!ok && openSettingsOnFail) {
                    handler.post(new Runnable() {
                        @Override
                        public void run() {
                            openBluetoothSettings();
                        }
                    });
                }
            }
        }, "hub-bt-reconnect").start();
        return true;
    }

    private void openBluetoothSettings() {
        try {
            startActivity(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
        } catch (Throwable ignored) {
        }
    }

    private String findBluetoothOutputName() {
        if (audioManager == null) return "";
        try {
            AudioDeviceInfo[] devs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
            if (devs == null) return "";
            for (AudioDeviceInfo d : devs) {
                int type = d.getType();
                if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                        || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                        || (Build.VERSION.SDK_INT >= 31 && type == AudioDeviceInfo.TYPE_BLE_HEADSET)) {
                    CharSequence name = d.getProductName();
                    if (name != null && name.length() > 0) {
                        return name.toString();
                    }
                    return "蓝牙耳机";
                }
            }
        } catch (Throwable ignored) {
        }
        return "";
    }

    private String buildAudioStateJson() {
        String btName = findBluetoothOutputName();
        boolean hasBt = btName.length() > 0;
        String savedName = hasBt ? btName : getSavedBtName();
        return "{\"native\":true"
                + ",\"enabled\":" + audioStreamer.isEnabled()
                + ",\"streaming\":" + audioStreamer.isStreaming()
                + ",\"playing\":" + audioStreamer.isPlayingAudio()
                + ",\"bluetooth\":" + hasBt
                + ",\"reconnecting\":" + reconnectingBt
                + ",\"btName\":\"" + jsonEsc(btName) + "\""
                + ",\"savedBtName\":\"" + jsonEsc(savedName) + "\""
                + ",\"error\":\"" + jsonEsc(audioStreamer.getError()) + "\"}";
    }

    private void pushAudioState() {
        final String json = buildAudioStateJson();
        handler.post(new Runnable() {
            @Override
            public void run() {
                if (web != null && !isFinishing()) {
                    web.evaluateJavascript(
                            "window.__onHubAudioState && window.__onHubAudioState(" + json + ");",
                            null
                    );
                }
            }
        });
    }

    private void syncAutoAudio(boolean resetMuteOnBtConnect) {
        boolean hasBt = findBluetoothOutputName().length() > 0;
        if (hasBt) {
            rememberConnectedA2dp();
            reconnectingBt = false;
            if (resetMuteOnBtConnect) {
                userMuted = false;
            }
            if (!userMuted && !audioStreamer.isEnabled()) {
                audioStreamer.setEnabled(true);
            }
        } else {
            // Safety for quiet office: stop streaming automatically when BT headphones disconnect
            if (audioStreamer.isEnabled()) {
                audioStreamer.setEnabled(false);
            }
        }
        pushAudioState();
    }

    private final class JsAudioBridge {
        @JavascriptInterface
        public boolean toggle() {
            boolean hasBt = findBluetoothOutputName().length() > 0;
            if (!hasBt && !audioStreamer.isEnabled()) {
                // One-tap reconnect to remembered Bluetooth headset instead of blasting phone speaker
                userMuted = false;
                if (findTargetBondedHeadset() != null && a2dpConnectSupported) {
                    tryReconnectLastBluetooth(true);
                    return false;
                }
                handler.post(new Runnable() {
                    @Override
                    public void run() {
                        openBluetoothSettings();
                    }
                });
                return false;
            }
            boolean next = !audioStreamer.isEnabled();
            userMuted = !next;
            audioStreamer.setEnabled(next);
            return next;
        }

        @JavascriptInterface
        public boolean reconnectBluetooth() {
            userMuted = false;
            return tryReconnectLastBluetooth(true);
        }

        @JavascriptInterface
        public void openBluetoothSettings() {
            handler.post(new Runnable() {
                @Override
                public void run() {
                    Hub.this.openBluetoothSettings();
                }
            });
        }

        @JavascriptInterface
        public boolean setEnabled(boolean on) {
            userMuted = !on;
            audioStreamer.setEnabled(on);
            return on;
        }

        @JavascriptInterface
        public String getState() {
            return buildAudioStateJson();
        }
    }

    private static boolean hasAudibleSound(byte[] buf, int len) {
        // Fast peak check (~1/4 samples, > 12 out of 32767 ≈ -68 dBFS)
        for (int i = 0; i + 1 < len; i += 8) {
            int sample = (buf[i + 1] << 8) | (buf[i] & 0xff);
            if (sample > 12 || sample < -12) {
                return true;
            }
        }
        return false;
    }

    private final class AudioStreamer {
        private volatile boolean enabled = false;
        private volatile boolean streaming = false;
        private volatile boolean playingAudio = false;
        private volatile String lastError = "";
        private volatile HttpURLConnection activeConn = null;
        private Thread worker = null;

        boolean isEnabled() {
            return enabled;
        }

        boolean isStreaming() {
            return streaming;
        }

        boolean isPlayingAudio() {
            return playingAudio;
        }

        String getError() {
            return lastError;
        }

        synchronized void setEnabled(boolean on) {
            if (on == enabled) {
                pushAudioState();
                return;
            }
            enabled = on;
            lastError = "";
            if (on) {
                worker = new Thread(new Runnable() {
                    @Override
                    public void run() {
                        streamLoop();
                    }
                }, "hub-audio");
                worker.setDaemon(true);
                worker.start();
            } else {
                streaming = false;
                playingAudio = false;
                HttpURLConnection conn = activeConn;
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {
                    }
                }
                if (worker != null) {
                    worker.interrupt();
                    worker = null;
                }
            }
            pushAudioState();
        }

        private int parseIntHeader(HttpURLConnection conn, String name, int fallback) {
            String raw = conn.getHeaderField(name);
            if (raw == null || raw.isEmpty()) return fallback;
            try {
                return Integer.parseInt(raw.trim());
            } catch (NumberFormatException e) {
                return fallback;
            }
        }

        private void streamLoop() {
            try {
                Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
            } catch (Throwable ignored) {
            }

            byte[] buf = new byte[3840];
            while (enabled) {
                HttpURLConnection conn = null;
                AudioTrack track = null;
                try {
                    URL url = new URL(AUDIO_STREAM_URL);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(3000);
                    conn.setReadTimeout(5000);
                    conn.setUseCaches(false);
                    conn.setRequestProperty("Connection", "close");
                    activeConn = conn;

                    int code = conn.getResponseCode();
                    if (code != 200) {
                        lastError = "音频服务异常 (" + code + ")";
                        throw new RuntimeException(lastError);
                    }

                    int rate = parseIntHeader(conn, "X-Audio-Rate", 48000);
                    int channels = parseIntHeader(conn, "X-Audio-Channels", 2);
                    int frameBytes = channels * 2;
                    int chMask = channels == 1
                            ? AudioFormat.CHANNEL_OUT_MONO
                            : AudioFormat.CHANNEL_OUT_STEREO;
                    int minBuf = AudioTrack.getMinBufferSize(rate, chMask, AudioFormat.ENCODING_PCM_16BIT);
                    int targetBuf = Math.max(minBuf * 3, rate * frameBytes * 140 / 1000);
                    targetBuf = (targetBuf / frameBytes) * frameBytes;

                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build();
                    AudioFormat fmt = new AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(rate)
                            .setChannelMask(chMask)
                            .build();
                    track = new AudioTrack.Builder()
                            .setAudioAttributes(attrs)
                            .setAudioFormat(fmt)
                            .setTransferMode(AudioTrack.MODE_STREAM)
                            .setBufferSizeInBytes(targetBuf)
                            .build();

                    // Stay paused while PC is silent so Bluetooth Multipoint releases A2DP to personal phone!
                    boolean trackPlaying = false;
                    long lastSoundMs = 0L;
                    lastError = "";
                    streaming = true;
                    playingAudio = false;
                    pushAudioState();

                    // Maintain exact PCM frame alignment across arbitrary TCP read splits!
                    InputStream in = conn.getInputStream();
                    int carry = 0;
                    while (enabled) {
                        int n = in.read(buf, carry, buf.length - carry);
                        if (n < 0) break;
                        if (n == 0) continue;
                        int total = carry + n;
                        int aligned = (total / frameBytes) * frameBytes;
                        if (aligned > 0) {
                            long now = System.currentTimeMillis();
                            if (hasAudibleSound(buf, aligned)) {
                                lastSoundMs = now;
                                if (!trackPlaying) {
                                    track.play();
                                    trackPlaying = true;
                                    playingAudio = true;
                                }
                                track.write(buf, 0, aligned, AudioTrack.WRITE_BLOCKING);
                            } else if (trackPlaying) {
                                if (now - lastSoundMs < SILENCE_STANDBY_MS) {
                                    track.write(buf, 0, aligned, AudioTrack.WRITE_BLOCKING);
                                } else {
                                    track.pause();
                                    track.flush();
                                    trackPlaying = false;
                                    playingAudio = false;
                                }
                            }
                        }
                        carry = total - aligned;
                        if (carry > 0) {
                            System.arraycopy(buf, aligned, buf, 0, carry);
                        }
                    }
                } catch (Throwable t) {
                    if (enabled) {
                        String msg = t.getMessage();
                        lastError = (msg != null && !msg.isEmpty()) ? msg : "音频连接中断";
                    }
                } finally {
                    streaming = false;
                    playingAudio = false;
                    activeConn = null;
                    if (track != null) {
                        try {
                            track.pause();
                            track.flush();
                            track.stop();
                        } catch (Throwable ignored) {
                        }
                        try {
                            track.release();
                        } catch (Throwable ignored) {
                        }
                    }
                    if (conn != null) {
                        try {
                            conn.disconnect();
                        } catch (Throwable ignored) {
                        }
                    }
                    pushAudioState();
                }

                if (enabled) {
                    try {
                        Thread.sleep(1200);
                    } catch (InterruptedException ignored) {
                    }
                }
            }
        }
    }

    private void immersive() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController bars = w.getInsetsController();
            if (bars != null) {
                bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsets.Type.systemBars());
            }
        } else {
            w.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }

    private boolean allowed(Uri u) {
        if (u == null) return false;
        String scheme = u.getScheme();
        return ("http".equals(scheme) || "ws".equals(scheme))
                && TARGET_HOST.equals(u.getEncodedAuthority());
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setStatusBarColor(0xff07090c);
        w.setNavigationBarColor(0xff07090c);
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams p = w.getAttributes();
            p.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(p);
        }

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audioManager != null) {
            audioDeviceCallback = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                    syncAutoAudio(true);
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                    syncAutoAudio(false);
                }
            };
            audioManager.registerAudioDeviceCallback(audioDeviceCallback, handler);
        }

        try {
            btAdapter = BluetoothAdapter.getDefaultAdapter();
            if (btAdapter != null) {
                btAdapter.getProfileProxy(this, a2dpListener, BluetoothProfile.A2DP);
            }
        } catch (Throwable ignored) {
        }

        web = new WebView(this);
        web.setBackgroundColor(0xff07090c);
        web.setKeepScreenOn(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " DesktopHubOffice/3");
        web.addJavascriptInterface(new JsAudioBridge(), "DesktopHubAudio");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !allowed(r.getUrl());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return allowed(r.getUrl()) ? null : new WebResourceResponse("text/plain", "UTF-8", null);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                pushAudioState();
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) {
                    handler.removeCallbacks(retryLoad);
                    handler.postDelayed(retryLoad, 2500);
                }
            }
        });

        setContentView(web);
        immersive();
        web.loadUrl(TARGET_URL);
        syncAutoAudio(false);
        handler.postDelayed(btReconnectTick, AUTO_RECONNECT_INTERVAL_MS);
    }

    @Override
    public void onBackPressed() {
        new AlertDialog.Builder(this)
                .setTitle("Desktop Hub Office")
                .setMessage("USB 本地地址：" + TARGET_URL)
                .setPositiveButton("重新加载", (d, w) -> {
                    immersive();
                    web.loadUrl(TARGET_URL);
                })
                .setNeutralButton("蓝牙设置", (d, w) -> openBluetoothSettings())
                .setNegativeButton("退出", (d, w) -> finish())
                .setOnDismissListener(d -> immersive())
                .show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        immersive();
        web.onResume();
        syncAutoAudio(false);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(btReconnectTick);
        handler.removeCallbacks(retryLoad);
        audioStreamer.setEnabled(false);
        if (btAdapter != null && a2dpProxy != null) {
            try {
                btAdapter.closeProfileProxy(BluetoothProfile.A2DP, a2dpProxy);
            } catch (Throwable ignored) {
            }
            a2dpProxy = null;
        }
        if (audioManager != null && audioDeviceCallback != null) {
            try {
                audioManager.unregisterAudioDeviceCallback(audioDeviceCallback);
            } catch (Throwable ignored) {
            }
        }
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
