<#
.SYNOPSIS
  Sets up email for BizFinder - the sign-in codes and sign-in alerts - step by step.

.DESCRIPTION
  Easiest: double-click "setup-email.bat" in the BizFinder folder.

    1. Gmail    checks the Gmail address and its app password by sending a test email from this computer
    2. Vercel   copies the settings to the clipboard, ready to paste
    3. Check    sends a test email through the website - nothing is switched on before that works
    4. Render   copies the last setting; from then on every sign-in with a password needs a code

  The app password is not saved anywhere. The secret that Vercel and Render share is kept on this computer,
  encrypted for your Windows account, so the steps can be repeated.

.PARAMETER Site
  The website's address.
.PARAMETER GmailOnly
  Only check the Gmail address and the app password.
#>
param(
  [string]$Site = 'https://biz-finder-snowy.vercel.app',
  [switch]$GmailOnly
)

# Works with Windows PowerShell 5.1 (built into Windows) and PowerShell 7. Kept ASCII-only on purpose.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$Site = $Site.TrimEnd('/')
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Windows.Forms
try { $Host.UI.RawUI.WindowTitle = 'BizFinder - set up email' } catch { }

function Write-Step([string]$Text) { Write-Host ''; Write-Host "> $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  OK  $Text" -ForegroundColor Green }
function Write-Note([string]$Text) { Write-Host "  $Text" -ForegroundColor Yellow }
function Open-Page([string]$Url) {
  Write-Host "  Opening $Url" -ForegroundColor DarkGray
  try { Start-Process $Url } catch { Write-Note 'It did not open: copy that address into your browser.' }
}

# A secret as plain text; it stays hidden while it is typed or pasted.
function Read-Secret([string]$Prompt) {
  return (New-Object Net.NetworkCredential '', (Read-Host $Prompt -AsSecureString)).Password
}

# Copies text for pasting, marked so that Windows keeps it out of the clipboard history (Win+V) and off other devices.
function Copy-Text([string]$Text) {
  $data = New-Object Windows.Forms.DataObject
  $data.SetText($Text)
  foreach ($format in 'ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard') {
    $data.SetData($format, (New-Object IO.MemoryStream (, (New-Object byte[] 4))))
  }
  [Windows.Forms.Clipboard]::SetDataObject($data, $true, 20, 100)
}

# The random text only Vercel and Render know. The same one every time, so the steps can be repeated.
function Get-RelaySecret {
  $file = Join-Path $env:LOCALAPPDATA 'BizFinder\mail-relay-secret.txt'
  if (Test-Path $file) {
    try { return (New-Object Net.NetworkCredential '', ((Get-Content $file -Raw).Trim() | ConvertTo-SecureString)).Password } catch { }
  }
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
  # Encrypted by Windows: only this account on this computer can read it.
  ConvertTo-SecureString $secret -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $file -Encoding ascii
  return $secret
}

# The answer of the website's mail relay, as an HTTP status: 0 = no answer.
function Invoke-Relay([string]$Method, [string]$Secret, [string]$To) {
  $request = @{ Method = $Method; Uri = "$Site/api/send-mail"; UseBasicParsing = $true; TimeoutSec = 60 }
  if ($Method -eq 'Post') {
    $text = 'The website can send email. Go back to the "set up email" window for the last step.'
    $request.Headers = @{ Authorization = "Bearer $Secret" }
    $request.ContentType = 'application/json'
    $request.Body = @{ to = $To; subject = 'BizFinder test email 2 of 2'; text = $text; html = "<p>$text</p>"; fromName = 'BizFinder' } | ConvertTo-Json -Compress
  }
  try { return [int](Invoke-WebRequest @request).StatusCode }
  catch { if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode } else { return 0 } }
}

# -- 1. Gmail ---------------------------------------------------------------------------------------------------
function Get-Gmail {
  Write-Step '1 of 4 - Gmail'
  Write-Host '  BizFinder sends its emails from a Gmail account. A new account just for BizFinder is best, because'
  Write-Host '  everyone who gets an email sees the address it came from. (A school account usually does not work.)'
  Write-Host ''
  do { $address = "$(Read-Host '  Gmail address')".Trim().ToLower() } until ($address -match '^[^@\s]+@[^@\s]+\.[^@\s]+$')

  Write-Host ''
  Write-Host '  Next, an APP PASSWORD for it - not the normal password of the account. In the page that opens:'
  Write-Host "    a. Sign in as $address."
  Write-Host '    b. If it says the setting is not available, first turn on 2-Step Verification:'
  Write-Host '       https://myaccount.google.com/signinoptions/twosv   Then open the page again.'
  Write-Host '    c. Type  BizFinder  as the app name, click Create, and copy the 16 letters.'
  Open-Page 'https://myaccount.google.com/apppasswords'
  while ($true) {
    Write-Host ''
    Write-Host '  Paste the app password here (right-click, or Ctrl+V). It stays hidden. Then press Enter.'
    $password = (Read-Secret '  App password') -replace '\s', ''
    if ($password -notmatch '^[A-Za-z]{16}$') {
      Write-Note 'An app password has exactly 16 letters. Copy it again - it is not the normal password of the account.'
      continue
    }
    Write-Host "  Sending a test email to $address ..."
    $env:SMTP_USER = $address
    $env:SMTP_PASSWORD = $password
    try { node (Join-Path $PSScriptRoot 'send-test-email.mjs') | Out-Null } finally { Remove-Item Env:SMTP_USER, Env:SMTP_PASSWORD }
    switch ($LASTEXITCODE) {
      0 { Write-Ok "It works: look in the inbox of $address (or its spam folder)."; return @{ Address = $address; Password = $password } }
      2 { Write-Note "Google refused it. Create a new app password - or, if $address is not the right address, start again." }
      3 { Write-Note 'Gmail could not be reached. Check your internet connection (a school network may block it), then try again.' }
      default { Write-Note 'The test email could not be sent. Try again.' }
    }
  }
}

# -- 2 and 3. Vercel, and a check that it works -----------------------------------------------------------------
function Set-Vercel($Gmail, [string]$Secret) {
  Write-Step '2 of 4 - Vercel (the website)'
  Write-Host '  In the page that opens: choose the BizFinder project, then  Settings > Environment Variables.'
  Open-Page 'https://vercel.com/dashboard'
  Copy-Text "SMTP_USER=$($Gmail.Address)`r`nSMTP_PASSWORD=$($Gmail.Password)`r`nMAIL_RELAY_SECRET=$Secret"
  Write-Ok 'The three settings are on your clipboard.'
  Write-Host '    a. Click  Add Environment Variable,  click its empty Key box and press Ctrl+V: that fills in all three.'
  Write-Host '    b. Click Save.'
  Write-Host '    c. Open  Deployments,  click the three dots of the first one,  then  Redeploy.  Wait until it says Ready.'
  while ($true) {
    Write-Host ''
    Read-Host '  Press Enter when it says Ready' | Out-Null
    Write-Step '3 of 4 - Check'
    Write-Host "  Sending a test email through $Site ..."
    switch (Invoke-Relay 'Post' $Secret $Gmail.Address) {
      200 { Write-Ok "The website can send email: a second test email is in the inbox of $($Gmail.Address)."; return }
      401 { Copy-Text $Secret; Write-Note 'Vercel has another MAIL_RELAY_SECRET. Edit it - the right value is on your clipboard now - then redeploy.' }
      503 { Write-Note 'Vercel does not use the settings yet. Check that all three are saved, and that you redeployed AFTER saving.' }
      502 { Write-Note 'Gmail did not take the message from Vercel. Check SMTP_USER and SMTP_PASSWORD there, then redeploy.' }
      0 { Write-Note 'The website did not answer. Check your internet connection, then try again.' }
      default { Write-Note "The website answered with error $_. Wait a minute, then try again." }
    }
  }
}

# -- 4. Render --------------------------------------------------------------------------------------------------
function Set-Render([string]$Secret) {
  Write-Step '4 of 4 - Render (switches it on)'
  Write-Host '  From here on, every sign-in to BizFinder with a password needs a code sent by email. Before you continue:'
  Write-Host '    - Every staff account needs an email its owner can open (Console > Users & roles). Accounts on'
  Write-Host '      @bizfinder.ph (the sample accounts) are asked for a real address at their next sign-in.'
  Write-Host "    - Sign in as an administrator at $Site and keep that tab open."
  Write-Host ''
  if ("$(Read-Host '  Ready? [y/N]')" -notmatch '^\s*y') { Write-Note 'Nothing was switched on. Run this again when you are ready.'; return }
  Write-Host ''
  Write-Host '  In the page that opens: choose  bizfinder-api,  then  Environment > Edit > Add variable.'
  Open-Page 'https://dashboard.render.com'
  Copy-Text 'MAIL_RELAY_SECRET'
  Write-Ok 'The NAME is on your clipboard: paste it into the Key box.'
  Read-Host '  Press Enter for the value' | Out-Null
  Copy-Text $Secret
  Write-Ok 'The VALUE is on your clipboard: paste it into the Value box, then click Save, rebuild and deploy.'
  Read-Host '  Press Enter when Render says the service is Live' | Out-Null
  Write-Host ''
  Write-Ok 'Done. Sign in from a private window: you should get a code by email.'
  Write-Host '  In the console, Settings > Accounts & security shows that email is on and sends a test email.'
  Write-Host '  To switch it off again - for example when codes do not arrive - delete MAIL_RELAY_SECRET on Render.'
}

Write-Host ''
Write-Host '  BizFinder - set up email (sign-in codes and sign-in alerts)' -ForegroundColor White
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Test-Path (Join-Path $root 'node_modules\nodemailer'))) {
  Write-Note 'Run setup.bat (or start-dev.bat) once first: it installs what this needs.'
  exit 1
}
if (-not $GmailOnly) {
  # Asked first, because Google shows an app password only once. The relay answers 405 to this; a website that does
  # not have it yet passes the question on to the API, which answers 404.
  Write-Host "  Checking $Site ..."
  switch (Invoke-Relay 'Get') {
    405 { break }
    0 { Write-Note "$Site did not answer. Check your internet connection, then run this again."; exit 1 }
    default { Write-Note 'The website does not have this feature yet. Deploy the latest version (git push), then run this again.'; exit 1 }
  }
}
try {
  $gmail = Get-Gmail
  if (-not $GmailOnly) {
    $secret = Get-RelaySecret
    Set-Vercel $gmail $secret
    Set-Render $secret
  }
} finally {
  [Windows.Forms.Clipboard]::Clear() # nothing secret stays there
}
