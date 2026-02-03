---
name: desktop-security
description: Desktop application security testing for Windows, macOS, and Linux applications. Covers binary analysis, privilege escalation, data storage, and inter-process communication security.
version: "1.0.0"
author: TYGR Security
tags:
  - desktop
  - windows
  - macos
  - linux
  - binary
  - reverse-engineering
task_types:
  - desktop
tools:
  - ghidra
  - ida
  - x64dbg
  - procmon
  - wireshark
  - dnspy
priority: 75
---

# Desktop Application Security Testing Skill

## Overview
This skill provides methodology for desktop application security testing across Windows, macOS, and Linux platforms. Focus on binary security, privilege escalation, data protection, and IPC security.

## Testing Methodology

### Phase 1: Reconnaissance

#### Application Profiling
```bash
# Windows - Application information
sigcheck -a application.exe
strings application.exe | findstr /i "password\|key\|secret\|token"

# Linux - Binary analysis
file application
strings application | grep -i "password\|key\|secret"
ldd application  # Shared library dependencies

# macOS - Binary information
otool -L application
codesign -dvvv application
```

#### Installation Analysis
- Monitor file system changes during installation
- Check for insecure permissions on installed files
- Review registry changes (Windows)
- Analyze launch agents/daemons (macOS)
- Check systemd services (Linux)

### Phase 2: Static Analysis

#### Windows PE Analysis
```bash
# Using PEStudio or similar
# Check for:
# - ASLR enabled
# - DEP/NX enabled
# - CFG (Control Flow Guard)
# - Stack canaries (/GS)
# - Safe SEH
# - Authenticode signature

# Command line check
dumpbin /headers application.exe | findstr /i "DLL\|ASLR\|DEP\|Guard"
```

#### .NET Application Analysis
```bash
# Decompile with dnSpy or ILSpy
# Look for:
# - Hardcoded credentials
# - Insecure cryptography
# - Sensitive data in strings
# - Debug symbols
# - Obfuscation level
```

#### Linux ELF Analysis
```bash
# Check security features
checksec --file=application

# Output example:
# RELRO: Full RELRO
# Stack: Canary found
# NX: NX enabled
# PIE: PIE enabled
```

#### macOS Mach-O Analysis
```bash
# Check code signing
codesign -dvvv --entitlements - application.app

# Check for hardened runtime
codesign -d --verbose=4 application.app | grep runtime

# Check entitlements
codesign -d --entitlements :- application.app
```

### Phase 3: Dynamic Analysis

#### Windows Process Monitoring
```powershell
# Process Monitor (ProcMon) filters:
# - Process Name: application.exe
# - Operation: CreateFile, RegSetValue, WriteFile

# API Monitor
# Hook sensitive APIs:
# - CryptEncrypt/CryptDecrypt
# - CreateFile/WriteFile
# - RegSetValue/RegQueryValue
# - socket/send/recv
```

#### Runtime Memory Analysis
```bash
# Dump process memory
procdump -ma <pid> dump.dmp

# Search for sensitive data
strings dump.dmp | grep -i "password\|secret\|key"

# Windows - Search memory with WinDbg
.foreach (addr { s -a 0 L?80000000 "password" }) { da addr }
```

#### Network Traffic Analysis
```bash
# Capture application traffic
wireshark -i any -f "host api.application.com"

# Look for:
# - Cleartext credentials
# - Insecure API calls
# - Certificate validation bypass
# - Sensitive data in requests
```

### Phase 4: Privilege Escalation Testing

#### Windows Privilege Escalation
```powershell
# Unquoted service paths
wmic service get name,displayname,pathname,startmode | findstr /i "auto" | findstr /i /v "c:\windows\\"

# Weak service permissions
accesschk.exe -uwcqv "Authenticated Users" * /accepteula
accesschk.exe -uwcqv "Users" * /accepteula

# DLL hijacking - check DLL search order
procmon.exe # Filter: NAME NOT FOUND, Path ends with .dll

# Scheduled tasks
schtasks /query /fo LIST /v | findstr /i "task\|run\|user"

# Auto-elevate applications
# Check manifest for requestedExecutionLevel="requireAdministrator"
```

#### Linux Privilege Escalation
```bash
# SUID binaries
find / -perm -4000 -type f 2>/dev/null

# Writable files owned by root
find / -writable -user root 2>/dev/null

# Capabilities
getcap -r / 2>/dev/null

# Sudo configuration
sudo -l
cat /etc/sudoers 2>/dev/null
```

#### macOS Privilege Escalation
```bash
# SUID binaries
find / -perm -4000 -type f 2>/dev/null

# TCC database (privacy permissions)
sqlite3 ~/Library/Application\ Support/com.apple.TCC/TCC.db "SELECT * FROM access"

# Launch agents/daemons with weak permissions
find /Library/Launch* -writable 2>/dev/null
find ~/Library/Launch* -writable 2>/dev/null

# Installer package analysis
pkgutil --expand installer.pkg /tmp/extracted
cat /tmp/extracted/Distribution
```

### Phase 5: Data Storage Security

#### Windows Data Storage
```powershell
# Check for sensitive data in:
# - AppData (Local, LocalLow, Roaming)
# - Registry
# - Windows Credential Manager

# Registry analysis
reg query "HKCU\Software\ApplicationName" /s
reg query "HKLM\Software\ApplicationName" /s

# SQLite databases
dir /s /b *.sqlite *.db

# Config files
findstr /si "password\|secret\|key" *.xml *.json *.ini *.config
```

#### Linux/macOS Data Storage
```bash
# Common locations
ls -la ~/.config/application/
ls -la ~/.application/

# Keychain access (macOS)
security find-generic-password -a "application" -g

# GNOME Keyring (Linux)
secret-tool search --all application app_name

# File permissions
find ~/.config/application -type f -exec ls -la {} \;
```

### Phase 6: Inter-Process Communication (IPC)

#### Windows IPC
```powershell
# Named Pipes
[System.IO.Directory]::GetFiles("\\.\\pipe\\")

# Test pipe permissions
accesschk.exe -w \pipe\application_pipe

# COM Objects
# Review registered COM objects for hijacking

# Windows Messages
# Use Spy++ to monitor window messages
```

#### Linux IPC
```bash
# Unix domain sockets
ss -x | grep application

# D-Bus services
busctl list | grep -i application
busctl introspect com.application.service /

# Shared memory
ipcs -m
```

#### macOS IPC
```bash
# XPC services
launchctl list | grep -i application

# Mach ports
lsmp <pid>

# Distributed notifications
# Monitor with notificationwatcher
```

## Common Vulnerabilities

### Critical
1. **Privilege Escalation** - SUID abuse, DLL hijacking, service misconfig
2. **Code Injection** - DLL injection, process hollowing
3. **Credential Storage** - Plaintext passwords, weak encryption
4. **Buffer Overflow** - Stack/heap corruption
5. **Arbitrary File Operations** - Write to sensitive locations

### High
1. **Insecure Updates** - No signature verification
2. **Weak Cryptography** - DES, MD5, hardcoded keys
3. **Debug Features** - Left enabled in production
4. **IPC Vulnerabilities** - Unauthorized access to pipes/sockets
5. **Path Traversal** - File operations with user input

### Medium
1. **Information Disclosure** - Verbose logging, error messages
2. **Insecure Permissions** - World-writable files/directories
3. **Missing Hardening** - ASLR, DEP, code signing
4. **Temporary File Handling** - Race conditions, predictable names

## Reporting Template

```yaml
finding:
  id: DESKTOP-001
  title: DLL Hijacking via Unquoted Service Path
  severity: high
  platform: Windows
  application: TargetApp v2.1
  cwe: CWE-427
  description: |
    The application's Windows service has an unquoted path that allows
    DLL hijacking attacks when the path contains spaces.
  steps_to_reproduce:
    - 1. Identify service path: "C:\Program Files\App Name\service.exe"
    - 2. Create malicious DLL at "C:\Program.dll"
    - 3. Restart service or system
    - 4. Code executes with SYSTEM privileges
  impact: |
    Local privilege escalation to SYSTEM. Any local user can gain
    complete control of the system.
  remediation: |
    1. Quote the service executable path
    2. Move installation to path without spaces
    3. Implement proper DLL search order
  references:
    - https://attack.mitre.org/techniques/T1574/001/
```

## Tools Reference

| Tool | Platform | Purpose |
|------|----------|---------|
| Ghidra | All | Reverse engineering |
| IDA Pro | All | Disassembly/decompilation |
| x64dbg | Windows | Debugging |
| WinDbg | Windows | Kernel debugging |
| dnSpy | Windows | .NET decompilation |
| ProcMon | Windows | Process monitoring |
| Wireshark | All | Network analysis |
| Frida | All | Dynamic instrumentation |
| Hopper | macOS | Disassembly |
| radare2 | All | Reverse engineering |
