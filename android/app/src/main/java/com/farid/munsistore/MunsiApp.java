package com.farid.munsistore;
import android.app.Application;
public class MunsiApp extends Application {
    @Override public void onCreate(){ super.onCreate(); Notifications.init(this); }
}
