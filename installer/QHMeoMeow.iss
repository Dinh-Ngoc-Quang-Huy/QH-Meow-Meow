; File cài đặt QHMeoMeow. Build bằng release.ps1
#ifndef Version
  #define Version "1.0.0"
#endif

[Setup]
AppId={{6C0D3B52-5B0E-4B6B-9C0A-3E1F7A2D9A41}
AppName=QHMeoMeow
AppVersion={#Version}
AppPublisher=Dinh Ngoc Quang Huy
AppSupportURL=https://github.com/Dinh-Ngoc-Quang-Huy/QH-Meow-Meow
; cài cho riêng người dùng: không cần quyền admin, tự cập nhật được
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\QHMeoMeow
DisableProgramGroupPage=yes
DisableDirPage=auto
OutputDir=..\dist
OutputBaseFilename=QHMeoMeow-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\QHMeoMeow.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Tasks]
Name: "autostart"; Description: "Khởi động cùng Windows"
Name: "desktopicon"; Description: "Tạo biểu tượng ngoài Desktop"

[Files]
Source: "..\target\release\QHMeoMeow.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\QHMeoMeow"; Filename: "{app}\QHMeoMeow.exe"
Name: "{autodesktop}\QHMeoMeow"; Filename: "{app}\QHMeoMeow.exe"; Tasks: desktopicon

[Registry]
; cập nhật im lặng không đụng tới lựa chọn người dùng đã đổi trong app
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "QHMeoMeow"; ValueData: """{app}\QHMeoMeow.exe"" --startup"; Tasks: autostart; Check: not WizardSilent

[Run]
Filename: "{app}\QHMeoMeow.exe"; Description: "Mở QHMeoMeow"; Flags: nowait postinstall skipifsilent
; sau khi tự cập nhật thì mở lại, không bật cửa sổ
Filename: "{app}\QHMeoMeow.exe"; Parameters: "--startup"; Flags: nowait; Check: WizardSilent

[Code]
// Đợi app đang chạy thoát hẳn (tối đa 10 giây) rồi mới ghi đè
function PrepareToInstall(var NeedsRestart: Boolean): String;
var I: Integer;
begin
  for I := 1 to 50 do
  begin
    if not CheckForMutexes('QHMeoMeow.Running') then Break;
    Sleep(200);
  end;
  Result := '';
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var Code: Integer;
begin
  if Step = usUninstall then
  begin
    // chỉ tắt đúng bản nằm trong thư mục cài
    Exec('powershell.exe', '-NoProfile -WindowStyle Hidden -Command "Get-Process QHMeoMeow -ErrorAction SilentlyContinue | Where-Object Path -eq ''' +
      ExpandConstant('{app}\QHMeoMeow.exe') + ''' | Stop-Process -Force"', '', SW_HIDE, ewWaitUntilTerminated, Code);
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'QHMeoMeow');
  end;
end;
