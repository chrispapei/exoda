// Τρέχει μετά το `cap add android` και προσαρμόζει το έργο που παράγεται.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const main = 'android/app/src/main';
function replace(file, from, to) {
  const text = readFileSync(file, 'utf8');
  if (!text.match(from)) throw new Error(`Δεν βρέθηκε ${from} στο ${file}`);
  writeFileSync(file, text.replace(from, to));
}

// Έκδοση και υπογραφή. Το versionCode πρέπει να αυξάνει σε κάθε ενημέρωση.
const build = 'android/app/build.gradle';
replace(build, 'versionCode 1', 'versionCode((System.getenv("GITHUB_RUN_NUMBER") ?: "1") as Integer)');
replace(build, 'versionName "1.0"', 'versionName "1." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")');
replace(build, '    buildTypes {', `    signingConfigs {
        release {
            storeFile file(System.getenv("KEYSTORE_FILE") ?: "missing.keystore")
            storePassword System.getenv("KEYSTORE_PASSWORD")
            keyAlias "exoda"
            keyPassword System.getenv("KEYSTORE_PASSWORD")
        }
    }
    buildTypes {`);
// Το ζητάει το plugin της SQLite (διπλό αρχείο στις βιβλιοθήκες του).
replace(build, '    buildTypes {', '    packagingOptions {\n        exclude "build-data.properties"\n    }\n    buildTypes {');
replace(build, 'minifyEnabled true', 'minifyEnabled false\n            signingConfig signingConfigs.release');

// Τα δεδομένα μένουν μόνο στο κινητό: χωρίς αυτόματο αντίγραφο στο cloud.
const manifest = `${main}/AndroidManifest.xml`;
replace(manifest, 'android:allowBackup="true"', 'android:allowBackup="false"');
replace(manifest, '</manifest>', '    <uses-permission android:name="android.permission.VIBRATE" />\n</manifest>');

// Εικονίδιο: € σε indigo φόντο.
mkdirSync(`${main}/res/drawable`, { recursive: true });
writeFileSync(`${main}/res/drawable/ic_exoda.xml`, `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:strokeColor="#FFFFFF" android:strokeWidth="7" android:strokeLineCap="round"
        android:pathData="M68,39 C55,29 39,39 39,54 C39,69 55,79 68,69 M31,49 L57,49 M31,59 L54,59" />
</vector>
`);
writeFileSync(`${main}/res/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#4F46E5</color>
</resources>
`);
for (const name of ['ic_launcher', 'ic_launcher_round']) {
  replace(`${main}/res/mipmap-anydpi-v26/${name}.xml`, '@mipmap/ic_launcher_foreground', '@drawable/ic_exoda');
}

// Οθόνη εκκίνησης στο χρώμα της εφαρμογής, χωρίς το λογότυπο του Capacitor.
replace(`${main}/res/values/styles.xml`, '<item name="android:background">@drawable/splash</item>',
  '<item name="windowSplashScreenBackground">#101116</item>\n        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>');
