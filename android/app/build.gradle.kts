plugins {
    id("com.android.application")
}

android {
    namespace = "com.farid.munsistore"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.farid.munsistore"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Installable out of the box; replace with a persistent keystore
            // (GitHub secrets) before Play Store / wide distribution.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}
