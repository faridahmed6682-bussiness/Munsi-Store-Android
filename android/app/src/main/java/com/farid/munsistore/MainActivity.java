package com.farid.munsistore;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Same-to-same wrapper: the exact React/Vite build (dist/) is bundled in
 * assets/www and served to the WebView from a local https origin, so the
 * Firebase backend, routing and UI behave exactly like the website.
 * Server-only /api/* endpoints mirror the Vercel deployment: the DB mirror
 * serves the seed file, everything else returns 404 JSON (the web app
 * already handles that gracefully, as on Vercel static hosting).
 */
public class MainActivity extends Activity {

    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int PERMISSION_REQUEST = 1002;

    private WebView webView;
    private WebView popupView;
    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingPermissionRequest;
    private String pendingGeolocationOrigin;
    private GeolocationPermissions.Callback pendingGeolocationCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Notifications.init(this);
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1003);
        }

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " MunsiStoreAndroid/1.0");

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        WebView.setWebContentsDebuggingEnabled(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                if (url != null && (url.equals(ORIGIN) || url.startsWith(ORIGIN + "/"))) {
                    view.evaluateJavascript("window.print=function(){try{AndroidBridge.printPage()}catch(e){}};", null);
                }
            }
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (url != null && "appassets.androidplatform.net".equals(url.getHost())) {
                    return serveAsset(url.getPath(), request.getMethod());
                }
                return null; // Firebase / Google / maps etc. go to the network unchanged.
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (url == null) return false;
                String scheme = url.getScheme();
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "geo".equals(scheme) || "intent".equals(scheme)
                        || "whatsapp".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                String host = url.getHost() == null ? "" : url.getHost();
                if (host.equals("wa.me") || host.endsWith("whatsapp.com")
                        || host.contains("google.") && url.getPath() != null && url.getPath().contains("/maps")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (Exception ignored) {}
                    return true;
                }
                return false; // other http(s) stays in-app, same as the website.
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin,
                                                           GeolocationPermissions.Callback callback) {
                if (!"https://appassets.androidplatform.net".equals(origin)) {
                    callback.invoke(origin, false, false);
                } else if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeolocationOrigin = origin;
                    pendingGeolocationCallback = callback;
                    requestPermissions(new String[]{
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION}, PERMISSION_REQUEST);
                }
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                boolean needsCamera = false;
                for (String resource : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needsCamera = true;
                }
                if (!"appassets.androidplatform.net".equals(request.getOrigin().getHost())) {
                    request.deny();
                } else if (needsCamera && checkSelfPermission(Manifest.permission.CAMERA)
                        != PackageManager.PERMISSION_GRANTED) {
                    pendingPermissionRequest = request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, PERMISSION_REQUEST);
                } else {
                    request.grant(request.getResources());
                }
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog,
                                          boolean isUserGesture, Message resultMsg) {
                // Google sign-in / external popups open in a child WebView.
                WebView child = new WebView(MainActivity.this);
                popupView = child;
                child.getSettings().setJavaScriptEnabled(true);
                child.getSettings().setDomStorageEnabled(true);
                CookieManager.getInstance().setAcceptThirdPartyCookies(child, true);
                child.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        Uri url = req.getUrl(); if (url == null) return false;
                        String scheme = url.getScheme(); String host = url.getHost() == null ? "" : url.getHost();
                        if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                                || "geo".equals(scheme) || "whatsapp".equals(scheme)
                                || host.equals("wa.me") || host.endsWith(".whatsapp.com") || host.equals("whatsapp.com")
                                || (host.contains("google.") && url.getPath() != null && url.getPath().contains("/maps"))) {
                            try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (Exception ignored) {}
                            return true;
                        }
                        return false;
                    }
                });
                child.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onCloseWindow(WebView window) {
                        ((ViewGroup) webView.getParent()).removeView(window);
                        if (popupView == window) popupView = null;
                        window.destroy();
                    }
                });
                child.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                ((ViewGroup) webView.getParent()).addView(child);
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(child);
                resultMsg.sendToTarget();
                return true;
            }
        });

        // Excel/report exports: hand downloads to the system.
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                if (url.startsWith("blob:") || url.startsWith("data:")) {
                    // Fetch the blob in-page and hand base64 to the native bridge.
                    String name = android.webkit.URLUtil.guessFileName(
                            url, contentDisposition, mimeType);
                    String js = "(async()=>{try{const r=await fetch("
                            + org.json.JSONObject.quote(url)
                            + ");const b=await r.blob();const rd=new FileReader();"
                            + "rd.onloadend=()=>AndroidBridge.saveBase64("
                            + org.json.JSONObject.quote(name) + ","
                            + org.json.JSONObject.quote(mimeType == null ? "application/octet-stream" : mimeType)
                            + ",rd.result.split(',')[1]);rd.readAsDataURL(b);}catch(e){}})()";
                    webView.evaluateJavascript(js, null);
                } else {
                    android.app.DownloadManager.Request req =
                            new android.app.DownloadManager.Request(Uri.parse(url));
                    req.setNotificationVisibility(
                            android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(
                            android.os.Environment.DIRECTORY_DOWNLOADS,
                            android.webkit.URLUtil.guessFileName(url, contentDisposition, mimeType));
                    ((android.app.DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
                }
            } catch (Exception ignored) {
            }
        });

        webView.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface
            public boolean isNativeApp() { return true; }
            private boolean trustedOrigin() {
                try { String u = webView.getUrl();
                    return u != null && (u.equals(ORIGIN) || u.startsWith(ORIGIN + "/")); }
                catch (Exception e) { return false; }
            }
            @android.webkit.JavascriptInterface
            public String getFcmToken() {
                if (!trustedOrigin()) return "";
                return getSharedPreferences("munsi", MODE_PRIVATE).getString("fcm_token", "");
            }
            @android.webkit.JavascriptInterface
            public String notificationPermission() {
                if (android.os.Build.VERSION.SDK_INT < 33) return "granted";
                return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        == PackageManager.PERMISSION_GRANTED ? "granted" : "default";
            }
            @android.webkit.JavascriptInterface
            public void requestNotificationPermission() {
                runOnUiThread(() -> {
                    if (android.os.Build.VERSION.SDK_INT >= 33) {
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1003);
                    }
                });
            }
            @android.webkit.JavascriptInterface
            public void showNotification(String title, String body, String url) {
                if (!trustedOrigin()) return;
                Notifications.show(MainActivity.this, title, body, url, null);
            }
            @android.webkit.JavascriptInterface
            public void googleSignIn() {
                if (!trustedOrigin()) return;
                runOnUiThread(() -> {
                    try {
                        com.google.android.libraries.identity.googleid.GetGoogleIdOption opt =
                            new com.google.android.libraries.identity.googleid.GetGoogleIdOption.Builder()
                                .setFilterByAuthorizedAccounts(false)
                                .setServerClientId("90144245357-ah0rh2n7gfvo06a2pb1lngqmhci0p7na.apps.googleusercontent.com")
                                .build();
                        androidx.credentials.GetCredentialRequest req =
                            new androidx.credentials.GetCredentialRequest.Builder()
                                .addCredentialOption(opt).build();
                        androidx.credentials.CredentialManager.create(MainActivity.this)
                            .getCredentialAsync(MainActivity.this, req, null,
                                java.util.concurrent.Executors.newSingleThreadExecutor(),
                                new androidx.credentials.CredentialManagerCallback<
                                    androidx.credentials.GetCredentialResponse,
                                    androidx.credentials.exceptions.GetCredentialException>() {
                                    public void onResult(androidx.credentials.GetCredentialResponse r) {
                                        String token = "";
                                        try {
                                            token = com.google.android.libraries.identity.googleid
                                                .GoogleIdTokenCredential.createFrom(r.getCredential().getData())
                                                .getIdToken();
                                        } catch (Exception ignored) {}
                                        final String t = token;
                                        runOnUiThread(() -> webView.evaluateJavascript(
                                            "window.dispatchEvent(new CustomEvent('munsi-google-token',{detail:"
                                            + org.json.JSONObject.quote(t) + "}))", null));
                                    }
                                    public void onError(androidx.credentials.exceptions.GetCredentialException e) {
                                        runOnUiThread(() -> webView.evaluateJavascript(
                                            "window.dispatchEvent(new CustomEvent('munsi-google-token',{detail:''}))", null));
                                    }
                                });
                    } catch (Exception e) {
                        webView.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('munsi-google-token',{detail:''}))", null);
                    }
                });
            }
            @android.webkit.JavascriptInterface
            public void printPage() {
                if (!trustedOrigin()) return;
                runOnUiThread(() -> {
                    try {
                        android.print.PrintManager pm = (android.print.PrintManager) getSystemService(PRINT_SERVICE);
                        pm.print("Munsi Store", webView.createPrintDocumentAdapter("Munsi Store"), null);
                    } catch (Exception ignored) {}
                });
            }
            @android.webkit.JavascriptInterface
            public void saveBase64(String name, String mime, String base64) {
                if (!trustedOrigin()) return;
                try {
                    byte[] data = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name);
                    values.put(android.provider.MediaStore.Downloads.MIME_TYPE, mime);
                    Uri uri = getContentResolver().insert(
                            android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (java.io.OutputStream out = getContentResolver().openOutputStream(uri)) {
                            out.write(data);
                        }
                        runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this,
                                "Downloads-এ সেভ হয়েছে: " + name,
                                android.widget.Toast.LENGTH_LONG).show());
                    }
                } catch (Exception ignored) {
                }
            }
        }, "AndroidBridge");

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            String open = getIntent() == null ? null : getIntent().getStringExtra("open_url");
            webView.loadUrl(ORIGIN + (open == null || open.isEmpty() ? "/" : (open.startsWith("/") ? open : "/" + open)));
        }
    }

    private WebResourceResponse serveAsset(String path, String method) {
        if (path == null || path.equals("/")) path = "/index.html";

        // Mirror vercel.json: GET /api/db/mirror -> seed file; writes and
        // other /api -> 404 so the app never thinks a server save succeeded.
        // /api/db/mirror intentionally 404s too: web code then loads the
        // bundled seed flagged non-live, so local data is never dropped.
        if (path.startsWith("/api/")) {
            byte[] body = "{\"error\":\"not available in app\"}".getBytes(StandardCharsets.UTF_8);
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Type", "application/json");
            return new WebResourceResponse("application/json", "UTF-8", 404, "Not Found",
                    headers, new ByteArrayInputStream(body));
        }

        if (path.equals("/sw.js") || path.equals("/custom-push-sw.js")) {
            return new WebResourceResponse("application/javascript", "UTF-8",
                    new ByteArrayInputStream(new byte[0]));
        }
        String assetPath = "www" + path;
        WebResourceResponse response = assetResponse(assetPath, mimeType(path));
        if (response != null) return response;

        // SPA fallback, same as the Vercel rewrite to /index.html.
        if (!path.contains(".")) {
            return assetResponse("www/index.html", "text/html");
        }
        return null;
    }

    private WebResourceResponse assetResponse(String assetPath, String mime) {
        try {
            InputStream input = getAssets().open(assetPath);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, input);
        } catch (IOException e) {
            return null;
        }
    }

    private String mimeType(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".mp4")) return "video/mp4";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 1003) return; // notification permission: nothing pending
        boolean granted = grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (pendingGeolocationCallback != null) {
            pendingGeolocationCallback.invoke(pendingGeolocationOrigin, granted, false);
            pendingGeolocationCallback = null;
            pendingGeolocationOrigin = null;
        }
        if (pendingPermissionRequest != null) {
            if (granted) {
                pendingPermissionRequest.grant(pendingPermissionRequest.getResources());
            } else {
                pendingPermissionRequest.deny();
            }
            pendingPermissionRequest = null;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String open = intent == null ? null : intent.getStringExtra("open_url");
        if (open != null && !open.isEmpty()) {
            webView.loadUrl(ORIGIN + (open.startsWith("/") ? open : "/" + open));
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (popupView != null) {
            if (popupView.canGoBack()) {
                popupView.goBack();
            } else {
                ((ViewGroup) webView.getParent()).removeView(popupView);
                popupView.destroy();
                popupView = null;
            }
        } else if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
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
