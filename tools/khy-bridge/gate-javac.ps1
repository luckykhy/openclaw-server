$jv = Split-Path (Get-Command java).Source
$env:Path += ";$jv"
$src = 'D:\Portable\khy-os\delivery\mobile\khy-os-client-app\android\app\src\main\java\com\khyos\khy_os_client'
$jar = 'C:\Users\25789\.khyos\android_sdk\platforms\android-36\android.jar'
$out = 'D:\Portable\openclaw-server\tools\khy-bridge\_apexbuild'
$files = @(
  (Join-Path $src 'bridge\AmooChatText.java'),
  (Join-Path $src 'bridge\AmooSafe.java')
)
javac -encoding UTF-8 -source 8 -target 8 -nowarn -bootclasspath $jar -sourcepath $src -d $out @files
if ($LASTEXITCODE -eq 0) {
  $n = (Get-ChildItem $out -Recurse -Filter '*.class' -ErrorAction SilentlyContinue).Count
  "GATE PASS ($n classes)"
} else {
  "GATE FAIL exit=$LASTEXITCODE"
}
