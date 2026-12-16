# Έξοδα για Android

Η ίδια εφαρμογή ως κανονική εγκατάσταση Android (Capacitor). Τα δεδομένα είναι σε
βάση SQLite στον ιδιωτικό χώρο της εφαρμογής, όχι στο Chrome. Το APK χτίζεται από
το GitHub Actions και εμφανίζεται στα Releases.

## Μία φορά: κλειδί υπογραφής

Το Android δέχεται ενημέρωση μόνο αν υπογράφεται με το ίδιο κλειδί. Κράτα το αρχείο
και τον κωδικό σε ασφαλές μέρος και ΜΗΝ τα ανεβάσεις στο repository.

1. Σε PowerShell (χρειάζεται JDK, π.χ. Temurin 21):

       keytool -genkeypair -keystore exoda.keystore -alias exoda -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Exoda"

   Θα ζητήσει κωδικό (τουλάχιστον 6 χαρακτήρες).

2. Αντιγραφή του αρχείου ως κείμενο στο πρόχειρο:

       [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\exoda.keystore")) | Set-Clipboard

3. GitHub > repository > Settings > Secrets and variables > Actions > New repository secret:
   - `KEYSTORE_BASE64`: επικόλληση από το πρόχειρο
   - `KEYSTORE_PASSWORD`: ο κωδικός του βήματος 1

## Build και εγκατάσταση

1. Actions > Build APK > Run workflow.
2. Όταν τελειώσει, από το κινητό: Releases > `exoda.apk` > εγκατάσταση
   (το Android θα ζητήσει άδεια για εγκατάσταση από αυτή την πηγή).

## Μεταφορά των παλιών εξόδων

1. Στην παλιά εφαρμογή (Chrome): Ρυθμίσεις > αντίγραφο ασφαλείας (κατεβαίνει αρχείο).
2. Στη νέα: Ρυθμίσεις > επαναφορά > διάλεξε το αρχείο.
3. Έλεγξε τα σύνολα και μετά απεγκατάστησε την παλιά.

Προσοχή: απεγκατάσταση ή «Διαγραφή δεδομένων» στη νέα εφαρμογή σβήνει τη βάση.
Κράτα αντίγραφα ασφαλείας.
