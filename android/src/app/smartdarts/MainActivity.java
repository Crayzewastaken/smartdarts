package app.smartdarts;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private WebView web;
    private static final int BG = 0xFF0B0D14;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window w = getWindow();
        w.setStatusBarColor(BG);
        w.setNavigationBarColor(BG);
        w.addFlags(128); // FLAG_KEEP_SCREEN_ON while playing
        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setOverScrollMode(2); // OVER_SCROLL_NEVER
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient());
        web.addJavascriptInterface(new Bridge(), "SDNative");
        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");
    }

    @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(function(){try{return !!(window.SD_onBack&&window.SD_onBack());}catch(e){return false;}})()",
            new ValueCallback<String>() {
                public void onReceiveValue(String v) {
                    if (!"true".equals(v)) finish();
                }
            });
    }

    public class Bridge {
        @JavascriptInterface
        public void shareText(final String text) {
            runOnUiThread(new Runnable() {
                public void run() {
                    Intent i = new Intent("android.intent.action.SEND");
                    i.setType("text/plain");
                    i.putExtra("android.intent.extra.TEXT", text);
                    i.putExtra("android.intent.extra.SUBJECT", "SmartDarts backup");
                    startActivity(Intent.createChooser(i, "Save SmartDarts backup"));
                }
            });
        }
        @JavascriptInterface
        public void openUrl(String url) {
            startActivity(new Intent("android.intent.action.VIEW", android.net.Uri.parse(url)));
        }
    }
}
