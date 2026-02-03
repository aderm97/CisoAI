---
name: cloud-security
description: Cloud infrastructure security assessment for AWS, Azure, and GCP environments. Includes IAM review, storage security, network configuration, and compliance checks.
version: "1.0.0"
author: TYGR Security
tags:
  - cloud
  - aws
  - azure
  - gcp
  - iam
  - s3
task_types:
  - cloud
  - compliance
tools:
  - prowler
  - scoutsuite
  - cloudsploit
  - pacu
  - azurehound
priority: 85
---

# Cloud Security Assessment Skill

## Overview
This skill provides comprehensive cloud security assessment methodology for AWS, Azure, and GCP environments. Focus on identity, storage, network, and compute security.

## AWS Security Assessment

### IAM Review

```bash
# List all users
aws iam list-users

# Check for users with console access and no MFA
aws iam list-users --query 'Users[*].UserName' --output text | while read user; do
  mfa=$(aws iam list-mfa-devices --user-name $user --query 'MFADevices' --output text)
  console=$(aws iam get-login-profile --user-name $user 2>/dev/null)
  if [ -z "$mfa" ] && [ -n "$console" ]; then
    echo "User without MFA: $user"
  fi
done

# Find overly permissive policies
aws iam list-policies --scope Local --query 'Policies[*].[PolicyName,Arn]' --output text
```

#### Critical IAM Checks
- [ ] Root account MFA enabled
- [ ] No access keys for root
- [ ] Password policy enforced
- [ ] No inline policies with *:*
- [ ] Least privilege for service accounts
- [ ] Cross-account role trust verification

### S3 Bucket Security

```bash
# List all buckets
aws s3api list-buckets --query 'Buckets[*].Name' --output text

# Check bucket ACLs
for bucket in $(aws s3api list-buckets --query 'Buckets[*].Name' --output text); do
  echo "Checking: $bucket"
  aws s3api get-bucket-acl --bucket $bucket
  aws s3api get-bucket-policy --bucket $bucket 2>/dev/null
  aws s3api get-public-access-block --bucket $bucket 2>/dev/null
done
```

#### S3 Security Checks
- [ ] Block public access enabled
- [ ] Encryption at rest (SSE-S3/SSE-KMS)
- [ ] No public ACLs
- [ ] Logging enabled
- [ ] Versioning enabled for sensitive data
- [ ] MFA delete for critical buckets

### EC2 Security

```bash
# Find instances with public IPs
aws ec2 describe-instances --query 'Reservations[*].Instances[?PublicIpAddress!=`null`].[InstanceId,PublicIpAddress]' --output table

# Check security groups for 0.0.0.0/0
aws ec2 describe-security-groups --query 'SecurityGroups[?IpPermissions[?IpRanges[?CidrIp==`0.0.0.0/0`]]].[GroupId,GroupName]'
```

### VPC Security
- [ ] Flow logs enabled
- [ ] Default security groups restrictive
- [ ] NACLs configured
- [ ] VPC endpoints for AWS services
- [ ] Transit gateway security

### Automated Scanning

```bash
# Using Prowler
prowler -M csv,html -f us-east-1

# Using ScoutSuite
scout aws --report-dir ./output
```

## Azure Security Assessment

### Azure AD Review

```powershell
# Connect to Azure AD
Connect-AzureAD

# List all users
Get-AzureADUser -All $true

# Find users without MFA
Get-MsolUser -All | Where-Object {$_.StrongAuthenticationMethods.Count -eq 0}

# List privileged roles
Get-AzureADDirectoryRole | ForEach-Object {
  $role = $_
  Get-AzureADDirectoryRoleMember -ObjectId $role.ObjectId | ForEach-Object {
    [PSCustomObject]@{
      Role = $role.DisplayName
      Member = $_.DisplayName
    }
  }
}
```

### Storage Account Security
- [ ] HTTPS-only enabled
- [ ] Blob public access disabled
- [ ] Network rules configured
- [ ] Soft delete enabled
- [ ] Encryption with customer keys (if required)

### Network Security
```bash
# List NSGs with any/any rules
az network nsg list --query "[].{Name:name, Rules:securityRules[?sourceAddressPrefix=='*' && destinationAddressPrefix=='*']}"
```

### Azure-specific Tools
```bash
# AzureHound for AD analysis
azurehound -u <user> -p <pass> -t <tenant>

# ScoutSuite for Azure
scout azure --report-dir ./output
```

## GCP Security Assessment

### IAM Review
```bash
# List all IAM bindings
gcloud projects get-iam-policy <project_id>

# Find overly permissive bindings
gcloud projects get-iam-policy <project_id> --format=json | jq '.bindings[] | select(.members[] | contains("allUsers") or contains("allAuthenticatedUsers"))'
```

### Storage Security
```bash
# List buckets
gsutil ls

# Check bucket permissions
gsutil iam get gs://<bucket_name>

# Find public buckets
for bucket in $(gsutil ls); do
  gsutil iam get $bucket 2>/dev/null | grep -q "allUsers\|allAuthenticatedUsers" && echo "PUBLIC: $bucket"
done
```

### GCP-specific Checks
- [ ] Service account key rotation
- [ ] VPC Service Controls
- [ ] Cloud Armor configured
- [ ] Binary Authorization
- [ ] Security Command Center findings

## Common Cloud Security Issues

### High Priority
1. **Exposed credentials** - API keys, access tokens in code/configs
2. **Public storage** - S3 buckets, blobs without authentication
3. **Overprivileged identities** - Admin access where not needed
4. **Unencrypted data** - Data at rest and in transit
5. **Missing MFA** - On privileged accounts

### Medium Priority
1. **Outdated resources** - Unpatched VMs, old AMIs
2. **Excessive logging** - Sensitive data in logs
3. **Weak network segmentation** - Flat network architecture
4. **Missing monitoring** - No alerting on security events

## Compliance Mapping

| Framework | AWS | Azure | GCP |
|-----------|-----|-------|-----|
| CIS | AWS CIS Benchmark | Azure CIS Benchmark | GCP CIS Benchmark |
| SOC 2 | AWS Artifact | Azure Compliance Manager | GCP Compliance Reports |
| PCI DSS | Prowler PCI checks | Azure PCI Blueprint | GCP PCI SAQ |

## Output Requirements
Document all findings with:
- Cloud provider and service affected
- Resource identifier
- Current configuration
- Recommended configuration
- Risk rating
- Compliance mapping
