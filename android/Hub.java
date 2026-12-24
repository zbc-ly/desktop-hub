package local.desktophub.pad;
import android.app.*;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import android.content.SharedPreferences;
import android.net.Uri;

public final class Hub extends Activity {
    private WebView web;
    private SharedPreferences prefs;
    private volatile String host;
    private boolean editing;

    private void immersive() {
        Window w=getWindow();
        if (Build.VERSION.SDK_INT>=30) {
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController bars=w.getInsetsController();
            if (bars!=null) {
                bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsets.Type.systemBars());
            }
        } else w.getDecorView().setSystemUiVisibility(5894);
    }
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if(focus) immersive();
    }
    private boolean allowed(Uri u) {
        return ("http".equals(u.getScheme()) || "ws".equals(u.getScheme()))
                && (host+":8788").equals(u.getEncodedAuthority());
    }
    public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs=getSharedPreferences("hub",MODE_PRIVATE);
        host=prefs.getString("host","192.168.31.16");
        Window w=getWindow();
        w.setStatusBarColor(0xff101215);
        w.setNavigationBarColor(0xff101215);
        if(Build.VERSION.SDK_INT>=28) {
            WindowManager.LayoutParams p=w.getAttributes();
            p.layoutInDisplayCutoutMode=Build.VERSION.SDK_INT>=30?3:1;
            w.setAttributes(p);
        }
        web=new WebView(this);
        web.setBackgroundColor(0xff101215);
        web.setKeepScreenOn(prefs.getBoolean("awake",true));
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString()+" DesktopHubPad/1");
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                return !allowed(r.getUrl());
            }
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                return allowed(r.getUrl())?null:new WebResourceResponse("text/plain","UTF-8",null);
            }
            public void onPageFinished(WebView v,String url){ CookieManager.getInstance().flush(); }
            public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
                if(r.isForMainFrame()) settings("电脑连接失败，请检查地址和电脑托盘");
            }
        });
        setContentView(web);
        immersive();
        load();
    }
    private void load(){web.loadUrl("http://"+host+":8788/");}
    public void onBackPressed(){ settings("Desktop Hub · 平板设置"); }
    private void settings(String title){
        if(editing||isFinishing())return;
        editing=true;
        LinearLayout layout=new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(48,12,48,12);
        EditText ip=new EditText(this);
        ip.setSingleLine(true);
        ip.setText(host);
        layout.addView(ip);
        CheckBox awake=new CheckBox(this);
        awake.setText("中控台在前台时，保持屏幕常亮");
        awake.setChecked(web.getKeepScreenOn());
        layout.addView(awake);
        AlertDialog d=new AlertDialog.Builder(this).setTitle(title).setMessage("电脑局域网 IPv4 地址（端口 8788）")
            .setView(layout).setNegativeButton("取消",null).setNeutralButton("退出",(a,b)->finish())
            .setPositiveButton("保存并连接",null).create();
        d.setOnDismissListener(a->{editing=false;immersive();});
        d.show();
        d.getButton(-1).setOnClickListener(v->{
            String h=ip.getText().toString().trim();
            if(!h.matches("(10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.).*") ||
               !h.matches("((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])")){
                ip.setError("请输入有效的局域网 IPv4 地址");return;
            }
            host=h;
            prefs.edit().putString("host",host).putBoolean("awake",awake.isChecked()).apply();
            web.setKeepScreenOn(awake.isChecked());
            d.dismiss();load();
        });
    }
    protected void onPause(){CookieManager.getInstance().flush();web.onPause();super.onPause();}
    protected void onResume(){super.onResume();web.onResume();}
    protected void onDestroy(){web.destroy();super.onDestroy();}
}
