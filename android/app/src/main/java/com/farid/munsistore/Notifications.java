package com.farid.munsistore;
import android.app.*;
import android.content.*;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
public class Notifications {
    public static final String CHANNEL_ALERTS="munsi_alerts";
    public static final String CHANNEL_OFFERS="munsi_offers";
    public static void init(Context c){
        createChannels(c);
        try{ if(FirebaseApp.getApps(c).isEmpty()) FirebaseApp.initializeApp(c); }catch(Exception ignored){}
        try{ FirebaseMessaging.getInstance().getToken().addOnSuccessListener(t->
            c.getSharedPreferences("munsi",Context.MODE_PRIVATE).edit().putString("fcm_token",t).apply()); }catch(Exception ignored){}
    }
    public static void createChannels(Context c){
        if(Build.VERSION.SDK_INT<26) return;
        NotificationManager nm=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel a=new NotificationChannel(CHANNEL_ALERTS,"অর্ডার ও জরুরি বার্তা",NotificationManager.IMPORTANCE_HIGH);
        a.setDescription("নতুন অর্ডার ও জরুরি নোটিফিকেশন"); a.enableVibration(true);
        NotificationChannel o=new NotificationChannel(CHANNEL_OFFERS,"অফার",NotificationManager.IMPORTANCE_DEFAULT);
        o.setDescription("অফার ও প্রচারণা");
        nm.createNotificationChannel(a); nm.createNotificationChannel(o);
    }
    public static void show(Context c,String title,String body,String url,String channel){
        createChannels(c);
        Intent i=new Intent(c,MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if(url!=null) i.putExtra("open_url",url);
        PendingIntent pi=PendingIntent.getActivity(c,(int)System.currentTimeMillis(),i,
            PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification n=new NotificationCompat.Builder(c,CHANNEL_OFFERS.equals(channel)?CHANNEL_OFFERS:CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle(title==null?"মুন্সী স্টোর":title)
            .setContentText(body==null?"":body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body==null?"":body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true).setContentIntent(pi).build();
        try{ NotificationManagerCompat.from(c).notify((int)System.currentTimeMillis(),n); }catch(SecurityException ignored){}
    }
}
