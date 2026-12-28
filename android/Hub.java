package local.desktophub.office;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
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
import java.net.HttpURLConnection;
import java.net.URL;

public final class Hub extends Activity {
    private static final String TARGET_HOST = "127.0.0.1:8789";
    private static final String TARGET_URL = "http://" + TARGET_HOST + "/";
    private static final String AUDIO_STREAM_URL = TARGET_URL + "api/audio/stream";

    private WebView web;
    private AudioManager audioManager;
    private AudioDeviceCallback audioDeviceCallback;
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
        return "{\"native\":true"
                + ",\"enabled\":" + audioStreamer.isEnabled()
                + ",\"streaming\":" + audioStreamer.isStreaming()
                + ",\"bluetooth\":" + hasBt
                + ",\"btName\":\"" + jsonEsc(btName) + "\""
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
            boolean next = !audioStreamer.isEnabled();
            userMuted = !next;
            audioStreamer.setEnabled(next);
            return next;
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

    private final class AudioStreamer {
        private volatile boolean enabled = false;
        private volatile boolean streaming = false;
        private volatile String lastError = "";
        private volatile HttpURLConnection activeConn = null;
        private Thread worker = null;

        boolean isEnabled() {
            return enabled;
        }

        boolean isStreaming() {
            return streaming;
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

                    track.play();
                    lastError = "";
                    streaming = true;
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
                            track.write(buf, 0, aligned, AudioTrack.WRITE_BLOCKING);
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

        web = new WebView(this);
        web.setBackgroundColor(0xff07090c);
        web.setKeepScreenOn(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " DesktopHubOffice/2");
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
                .setNeutralButton("退出", (d, w) -> finish())
                .setNegativeButton("取消", (d, w) -> immersive())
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
        audioStreamer.setEnabled(false);
        if (audioManager != null && audioDeviceCallback != null) {
            try {
                audioManager.unregisterAudioDeviceCallback(audioDeviceCallback);
            } catch (Throwable ignored) {
            }
        }
        handler.removeCallbacks(retryLoad);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
