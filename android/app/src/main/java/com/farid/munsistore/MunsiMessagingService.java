package com.farid.munsistore;
import android.content.Context;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
public class MunsiMessagingService extends FirebaseMessagingService {
    @Override public void onNewToken(String token){
        getSharedPreferences("munsi",Context.MODE_PRIVATE).edit().putString("fcm_token",token).apply();
    }
    @Override public void onMessageReceived(RemoteMessage m){
        String title=null,body=null,url=null,channel=null;
        if(m.getNotification()!=null){title=m.getNotification().getTitle();body=m.getNotification().getBody();}
        if(m.getData()!=null){ if(title==null)title=m.getData().get("title"); if(body==null)body=m.getData().get("body");
            url=m.getData().get("url"); channel=m.getData().get("channel"); }
        Notifications.show(this,title,body,url,channel);
    }
}
