---
name: mobile-security
description: Mobile application security testing for iOS and Android apps. Includes static analysis, dynamic testing, API security, and data storage review following OWASP MASVS/MASTG.
version: "1.0.0"
author: TYGR Security
tags:
  - mobile
  - ios
  - android
  - api
  - reverse-engineering
task_types:
  - mobile
tools:
  - mobsf
  - frida
  - objection
  - jadx
  - apktool
  - hopper
priority: 80
---

# Mobile Application Security Testing Skill

## Overview
This skill provides comprehensive mobile application security testing methodology following OWASP Mobile Application Security Verification Standard (MASVS) and Mobile Application Security Testing Guide (MASTG).

## OWASP MASVS Categories

### MASVS-STORAGE: Data Storage
Test for sensitive data exposure in:
- Local storage (SharedPreferences, NSUserDefaults)
- SQLite databases
- Keychain/Keystore usage
- Backup files
- Clipboard
- Logs

### MASVS-CRYPTO: Cryptography
Verify:
- Strong algorithms (AES-256, RSA-2048+)
- Proper key management
- No hardcoded keys
- Secure random number generation

### MASVS-AUTH: Authentication
Test:
- Local authentication (biometrics)
- Session management
- Token storage
- Re-authentication for sensitive actions

### MASVS-NETWORK: Network Communication
Check:
- TLS implementation
- Certificate pinning
- No cleartext traffic
- Hostname verification

### MASVS-PLATFORM: Platform Interaction
Review:
- IPC mechanisms
- WebView security
- Deep link handling
- Permission usage

### MASVS-CODE: Code Quality
Analyze:
- Debug flags
- Exception handling
- Memory corruption
- Reverse engineering protections

### MASVS-RESILIENCE: Resilience
Test (if required):
- Root/jailbreak detection
- Anti-tampering
- Anti-debugging
- Obfuscation

## Android Testing

### Static Analysis

```bash
# Decompile APK
apktool d app.apk -o app_decompiled/

# Decompile to Java
jadx -d output/ app.apk

# Automated analysis with MobSF
docker run -it -p 8000:8000 opensecurity/mobile-security-framework-mobsf
```

#### AndroidManifest.xml Review
```xml
<!-- Check for -->
android:debuggable="true"  <!-- Should be false -->
android:allowBackup="true" <!-- Should be false -->
android:usesCleartextTraffic="true" <!-- Should be false -->

<!-- Exported components without permissions -->
<activity android:exported="true" ... />
<receiver android:exported="true" ... />
<service android:exported="true" ... />
<provider android:exported="true" ... />
```

#### Sensitive Data in Code
```bash
# Search for hardcoded secrets
grep -rn "api[_-]?key\|secret\|password\|token" app_decompiled/

# Find URLs
grep -rn "http://\|https://" app_decompiled/smali/

# Check for sensitive files
find app_decompiled/ -name "*.db" -o -name "*.sqlite" -o -name "*.json"
```

### Dynamic Analysis

```bash
# Start Frida server on device
adb push frida-server /data/local/tmp/
adb shell "chmod 755 /data/local/tmp/frida-server"
adb shell "/data/local/tmp/frida-server &"

# Bypass SSL pinning with objection
objection -g com.app.name explore
# Inside objection:
android sslpinning disable
```

#### Frida Scripts
```javascript
// Bypass root detection
Java.perform(function() {
    var RootDetection = Java.use('com.app.RootDetection');
    RootDetection.isRooted.implementation = function() {
        console.log('Root check bypassed');
        return false;
    };
});

// Hook encryption functions
Java.perform(function() {
    var Cipher = Java.use('javax.crypto.Cipher');
    Cipher.doFinal.overload('[B').implementation = function(input) {
        console.log('Cipher input: ' + input);
        var result = this.doFinal(input);
        console.log('Cipher output: ' + result);
        return result;
    };
});
```

## iOS Testing

### Static Analysis

```bash
# Extract IPA
unzip app.ipa -d app_extracted/

# Check binary properties
otool -l Payload/App.app/App | grep -A 5 "LC_ENCRYPTION_INFO"

# Check for PIE
otool -hv Payload/App.app/App | grep PIE

# Check for ARC
otool -I -v Payload/App.app/App | grep _objc_release
```

#### Info.plist Review
```xml
<!-- Check for -->
<key>NSAppTransportSecurity</key>
<dict>
    <key>NSAllowsArbitraryLoads</key>
    <true/>  <!-- Should be false -->
</dict>

<!-- URL schemes -->
<key>CFBundleURLTypes</key>
```

### Dynamic Analysis (Jailbroken Device)

```bash
# Frida on iOS
frida -U -f com.app.name -l script.js

# Using objection
objection -g com.app.name explore
# Inside objection:
ios sslpinning disable
ios keychain dump
```

#### Keychain Dump
```javascript
// Dump keychain with Frida
ObjC.choose(ObjC.classes.NSMutableDictionary, {
    onMatch: function(instance) {
        if (instance.objectForKey_('kSecClass')) {
            console.log(instance.toString());
        }
    },
    onComplete: function() {}
});
```

## API Security Testing

Mobile apps typically communicate with backend APIs:

1. **Intercept traffic** using Burp Suite/mitmproxy
2. **Bypass certificate pinning** first
3. **Test API endpoints** for:
   - Authentication bypass
   - Authorization flaws (BOLA/BFLA)
   - Injection attacks
   - Rate limiting
   - Data exposure

### API Testing Checklist
- [ ] Authentication token security
- [ ] Session timeout
- [ ] API versioning
- [ ] Error handling (no stack traces)
- [ ] Input validation
- [ ] Output encoding
- [ ] CORS policy (if web APIs)

## Common Vulnerabilities

### Critical
1. Hardcoded credentials/API keys
2. Insecure data storage
3. Missing certificate pinning
4. Cleartext traffic
5. Insecure authentication

### High
1. Debug mode enabled
2. Backup enabled with sensitive data
3. Exported components without auth
4. Weak cryptography
5. SQL injection in local DB

### Medium
1. Excessive logging
2. Missing root/jailbreak detection
3. Clipboard data exposure
4. WebView vulnerabilities
5. Insecure deep links

## Reporting Format

For each finding:
- Platform (iOS/Android)
- MASVS category
- CWE identifier
- Steps to reproduce
- POC code/screenshots
- Business impact
- Remediation steps
