package io.github.ggomgi.jejuoreum;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/**
 * 오늘, 제주 — 배포된 사이트를 앱 화면으로 보여 주는 웹뷰 앱.
 * 화면·서버·DB(Supabase)는 모두 사이트가 그대로 쓰고, 이 앱은 그 주소를 열어 주기만 한다.
 * 사이트를 고쳐서 배포하면 앱을 다시 만들지 않아도 바로 바뀐다.
 */
public class MainActivity extends Activity {

    /** 앱이 여는 배포 주소. 이 주소(호스트) 밖으로 가는 링크는 앱 안에서 열지 않는다. */
    static final String START_URL = "https://jeju-oreum-nu.vercel.app/";
    static final String HOST = "jeju-oreum-nu.vercel.app";

    /** 사이트의 가짜 상태 표시줄(시계·배터리 그림)을 숨긴다. 진짜 상태 표시줄이 이미 있으므로. */
    private static final String HIDE_FAKE_STATUS =
            "(function(){if(document.getElementById('app-no-status'))return;"
            + "var s=document.createElement('style');s.id='app-no-status';"
            + "s.textContent='.status{display:none !important}';"
            + "document.head.appendChild(s);})();";

    /** 뒤로 가기: 열린 도우미 창을 닫고, 없으면 화면의 ‹ 버튼을 누른다. 할 일이 없으면 none. */
    private static final String BACK_JS =
            "(function(){function vis(e){return !!(e&&e.getClientRects().length);}"
            + "var p=document.getElementById('chat-panel');"
            + "if(vis(p)){var c=[].filter.call(p.querySelectorAll('button'),"
            + "function(x){return x.textContent.trim()==='\u2715';})[0];"
            + "if(c){c.click();return 'back';}}"
            + "var b=[].filter.call(document.querySelectorAll('#screen button'),"
            + "function(x){return vis(x)&&x.textContent.trim()==='\u2039';});"
            + "if(b.length){b[0].click();return 'back';}"
            + "return 'none';})()";

    private WebView webView;
    private ProgressBar progress;
    private LinearLayout errorView;
    private boolean loadFailed;
    private boolean rendererGone;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.cream));

        webView = new WebView(this);
        webView.setBackgroundColor(getColor(R.color.cream));
        configure(webView);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(ColorStateList.valueOf(getColor(R.color.sea)));
        progress.setVisibility(View.GONE);
        root.addView(progress, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP));

        errorView = buildErrorView();
        root.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);
        load();
    }

    private void configure(WebView view) {
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                 // 로그인 정보(localStorage)가 앱을 껐다 켜도 남게
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " JejuOreumApp/1.0");

        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView v, int newProgress) {
                progress.setProgress(newProgress);
                progress.setVisibility(newProgress < 100 ? View.VISIBLE : View.GONE);
            }
        });

        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost())) {
                    return false;                     // 우리 사이트 안의 이동은 앱 안에서
                }
                openOutside(uri);                     // 그 밖의 링크는 브라우저·전화·메일 앱으로
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (!loadFailed) {
                    v.evaluateJavascript(HIDE_FAKE_STATUS, null);
                }
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showError();
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                rendererGone = true;                  // 앱이 같이 죽지 않게 안내 화면으로
                showError();
                return true;
            }
        });
    }

    private void load() {
        loadFailed = false;
        errorView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(START_URL);
    }

    private void showError() {
        loadFailed = true;
        webView.setVisibility(View.INVISIBLE);
        progress.setVisibility(View.GONE);
        errorView.setVisibility(View.VISIBLE);
    }

    private void retry() {
        if (rendererGone) {
            recreate();                               // 웹뷰가 죽었으면 화면째 새로 만든다
        } else {
            load();
        }
    }

    private void openOutside(Uri uri) {
        String scheme = uri.getScheme();
        boolean allowed = "http".equals(scheme) || "https".equals(scheme)
                || "mailto".equals(scheme) || "tel".equals(scheme);
        if (!allowed) {
            return;                                   // intent: 같은 주소는 열지 않는다
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // 열어 줄 앱이 없으면 아무 일도 하지 않는다
        }
    }

    private LinearLayout buildErrorView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(32), dp(32), dp(32), dp(32));
        box.setBackgroundColor(getColor(R.color.cream));
        box.setVisibility(View.GONE);

        TextView title = new TextView(this);
        title.setText(R.string.offline_title);
        title.setTextSize(20);
        title.setTextColor(getColor(R.color.ink));
        title.setGravity(Gravity.CENTER);
        title.setTypeface(title.getTypeface(), android.graphics.Typeface.BOLD);
        box.addView(title);

        TextView body = new TextView(this);
        body.setText(R.string.offline_body);
        body.setTextSize(15);
        body.setTextColor(getColor(R.color.ink2));
        body.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bodyLp.topMargin = dp(8);
        box.addView(body, bodyLp);

        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setTextColor(getColor(android.R.color.white));
        retry.setBackgroundTintList(ColorStateList.valueOf(getColor(R.color.sea)));
        retry.setMinHeight(dp(48));
        retry.setMinWidth(dp(160));
        retry.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                retry();
            }
        });
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        btnLp.topMargin = dp(24);
        box.addView(retry, btnLp);
        return box;
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    @Override
    public void onBackPressed() {
        if (errorView.getVisibility() == View.VISIBLE) {
            super.onBackPressed();
            return;
        }
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        webView.evaluateJavascript(BACK_JS, new android.webkit.ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (!"\"back\"".equals(value)) {
                    finish();                         // 돌아갈 화면이 없으면 앱을 닫는다
                }
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            ((ViewGroup) webView.getParent()).removeView(webView);
            webView.destroy();
        }
        super.onDestroy();
    }
}
