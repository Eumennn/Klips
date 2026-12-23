import java.security.KeyStore

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "click.klips.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "click.klips.app"
        minSdk = 29          // Android 10+: saving to the gallery needs no storage permission
        targetSdk = 35
        versionCode = (findProperty("versionCode") as String?)?.toInt() ?: 1   // GitHub passes its run number
        versionName = "0.1.0"
    }

    // yt-dlp + Python + FFmpeg are native and make up most of the size: one APK per kind of phone
    // (arm64-v8a: nearly all; armeabi-v7a: old 32-bit ones). -PwithX86: only the emulator's
    splits {
        abi {
            isEnable = true
            reset()
            if (project.hasProperty("withX86")) include("x86_64") else include("arm64-v8a", "armeabi-v7a")
            isUniversalApk = false
        }
    }

    // The key that lets a new version install over the old one. Only on GitHub (secrets
    // ANDROID_KEY_*); without it the release APK is simply not signed
    val keyFile = System.getenv("KLIPS_KEY_FILE")
    val keyPass = System.getenv("KLIPS_KEY_PASSWORD")
    if (!keyFile.isNullOrEmpty() && !keyPass.isNullOrEmpty()) {
        signingConfigs.create("klips") {
            storeFile = file(keyFile)
            storeType = "PKCS12"
            storePassword = keyPass
            keyPassword = keyPass
            keyAlias = KeyStore.getInstance("PKCS12")
                .apply { file(keyFile).inputStream().use { load(it, keyPass.toCharArray()) } }
                .aliases().nextElement()
        }
    }

    buildFeatures { buildConfig = true }
    buildTypes {
        debug { buildConfigField("String", "UPDATE_URL", "\"http://10.0.2.2:8123/android.json\"") }   // the emulator test's
        release {
            buildConfigField("String", "UPDATE_URL", "\"https://klips.click/android.json\"")
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("klips")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    // youtubedl-android runs the bundled Python from extracted native libraries
    packaging { jniLibs { useLegacyPackaging = true } }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.viewpager2:viewpager2:1.1.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    implementation("io.github.junkfood02.youtubedl-android:ffmpeg:0.18.1")
}
