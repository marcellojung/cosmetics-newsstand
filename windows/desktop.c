// Native x64 tray. One process per desktop session owns the local Python host.
#define _UNICODE
#define COBJMACROS
#include <windows.h>
#include <shlobj.h>
#include <shellapi.h>
#include <strsafe.h>

#define TITLE L"화장품 뉴스 스탠드"
#define CLASS L"CosmeticsNewsstand.Desktop"
enum { OPEN = 1, LOGIN, QUIT, TRAY = WM_APP + 1, REOPEN };
static WCHAR exe[MAX_PATH], folder[MAX_PATH], startup[MAX_PATH];
static NOTIFYICONDATAW icon;
static HANDLE commands, worker;
static UINT explorerReady;

static void error(LPCWSTR msg) {
    MessageBoxW(NULL, msg, TITLE, MB_OK | MB_ICONERROR);
}

// The user can also see and remove this shortcut in shell:startup.
static BOOL loginEnabled(void) {
    return startup[0] && GetFileAttributesW(startup) != INVALID_FILE_ATTRIBUTES;
}

static BOOL toggleLogin(void) {
    if (!startup[0]) return FALSE;
    if (loginEnabled()) return DeleteFileW(startup);
    IShellLinkW *link;
    HRESULT hr = CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER,
                                  &IID_IShellLinkW, (void **)&link);
    if (FAILED(hr)) return FALSE;
    hr = IShellLinkW_SetPath(link, exe);
    if (SUCCEEDED(hr)) hr = IShellLinkW_SetArguments(link, L"--tray");
    if (SUCCEEDED(hr)) hr = IShellLinkW_SetWorkingDirectory(link, folder);
    IPersistFile *file;
    if (SUCCEEDED(hr)) hr = IShellLinkW_QueryInterface(link, &IID_IPersistFile, (void **)&file);
    if (SUCCEEDED(hr)) {
        hr = IPersistFile_Save(file, startup, TRUE);
        IPersistFile_Release(file);
    }
    IShellLinkW_Release(link);
    return SUCCEEDED(hr);
}

static BOOL startHost(void) {
    WCHAR python[MAX_PATH];
    if (FAILED(StringCchPrintfW(python, MAX_PATH, L"%s\\runtime\\python.exe", folder))) return FALSE;
    WCHAR cmd[] = L"python.exe -B windows\\app.py --desktop";
    SECURITY_ATTRIBUTES sa = { sizeof(sa), NULL, TRUE };
    HANDLE input;
    if (!CreatePipe(&input, &commands, &sa, 0)) return FALSE;
    HANDLE sink = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_WRITE | FILE_SHARE_READ,
                               &sa, OPEN_EXISTING, 0, NULL);
    STARTUPINFOW si = { .cb = sizeof(si), .dwFlags = STARTF_USESTDHANDLES,
        .hStdInput = input, .hStdOutput = sink, .hStdError = sink };
    PROCESS_INFORMATION pi;
    BOOL ok = sink != INVALID_HANDLE_VALUE && SetHandleInformation(commands, HANDLE_FLAG_INHERIT, 0)
        && CreateProcessW(python, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, folder, &si, &pi);
    CloseHandle(input);
    if (sink != INVALID_HANDLE_VALUE) CloseHandle(sink);
    if (!ok) { CloseHandle(commands); return FALSE; }
    CloseHandle(pi.hThread);
    worker = pi.hProcess;
    return TRUE;
}

static void openNews(void) {
    DWORD written;
    if (!WriteFile(commands, "open\n", 5, &written, NULL))
        error(L"뉴스 창을 열 수 없습니다. 앱을 다시 실행해 주세요.");
}

static void showMenu(HWND hwnd) {
    HMENU menu = CreatePopupMenu();
    AppendMenuW(menu, MF_STRING, OPEN, L"뉴스 열기");
    SetMenuDefaultItem(menu, OPEN, FALSE);
    AppendMenuW(menu, MF_STRING | (loginEnabled() ? MF_CHECKED : 0), LOGIN,
                L"로그인 시 트레이에서 자동 실행");
    AppendMenuW(menu, MF_SEPARATOR, 0, NULL);
    AppendMenuW(menu, MF_STRING, QUIT, L"트레이 앱 종료");
    POINT pos;
    GetCursorPos(&pos);
    SetForegroundWindow(hwnd);
    UINT id = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, pos.x, pos.y, 0, hwnd, NULL);
    DestroyMenu(menu);
    PostMessageW(hwnd, WM_NULL, 0, 0);
    if (id == OPEN) openNews();
    if (id == LOGIN && !toggleLogin()) error(L"시작프로그램 설정을 변경할 수 없습니다.");
    if (id == QUIT) DestroyWindow(hwnd);
}

static LRESULT CALLBACK events(HWND hwnd, UINT msg, WPARAM w, LPARAM l) {
    if (msg == explorerReady && explorerReady) {
        Shell_NotifyIconW(NIM_ADD, &icon);
        return 0;
    }
    switch (msg) {
    case REOPEN: openNews(); return 0;
    case TRAY:
        if (l == WM_LBUTTONDBLCLK || l == NIN_KEYSELECT) openNews();
        if (l == WM_RBUTTONUP || l == WM_CONTEXTMENU) showMenu(hwnd);
        return 0;
    case WM_TIMER:
        if (WaitForSingleObject(worker, 0) == WAIT_OBJECT_0) {
            KillTimer(hwnd, 1);
            error(L"수집기가 종료됐습니다. 설치 폴더에서 Check.cmd를 실행해 주세요.");
            DestroyWindow(hwnd);
        }
        return 0;
    case WM_DESTROY:
        Shell_NotifyIconW(NIM_DELETE, &icon);
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, w, l);
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE prev, PWSTR args, int show) {
    BOOL silent = wcscmp(args, L"--tray") == 0;
    HANDLE mutex = CreateMutexW(NULL, FALSE, L"Local\\" CLASS);
    if (!mutex) return 1;
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        if (!silent) {
            HWND other = NULL;
            for (int i = 0; i < 50 && !other; i++) {
                other = FindWindowW(CLASS, NULL);
                if (!other) Sleep(50);
            }
            if (other) PostMessageW(other, REOPEN, 0, 0);
            else error(L"실행 중입니다. 잠시 후 다시 열어 주세요.");
        }
        return 0;
    }
    DWORD length = GetModuleFileNameW(NULL, exe, MAX_PATH);
    if (!length || length >= MAX_PATH || !wcsrchr(exe, L'\\')) {
        error(L"설치 경로를 확인해 주세요."); return 1;
    }
    StringCchCopyW(folder, MAX_PATH, exe);
    *wcsrchr(folder, L'\\') = 0;
    HRESULT com = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (SUCCEEDED(com) && SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_STARTUP, NULL, 0, startup))) {
        if (FAILED(StringCchCatW(startup, MAX_PATH, L"\\CosmeticsNewsstand.lnk"))) startup[0] = 0;
    }
    explorerReady = RegisterWindowMessageW(L"TaskbarCreated");
    WNDCLASSW wc = { .lpfnWndProc = events, .hInstance = instance, .lpszClassName = CLASS };
    if (!RegisterClassW(&wc) || !startHost()) {
        error(L"앱을 시작할 수 없습니다. 설치 또는 압축 풀기를 다시 진행해 주세요."); return 1;
    }
    HWND hwnd = CreateWindowW(CLASS, TITLE, WS_POPUP, 0, 0, 0, 0, NULL, NULL, instance, NULL);
    if (!hwnd) { error(L"트레이 창을 만들 수 없습니다."); return 1; }
    icon.cbSize = sizeof(icon);
    icon.hWnd = hwnd;
    icon.uID = 1;
    icon.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
    icon.uCallbackMessage = TRAY;
    icon.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
    StringCchCopyW(icon.szTip, ARRAYSIZE(icon.szTip), TITLE L" · 더블클릭으로 열기");
    // Explorer can still be starting when Windows processes Startup shortcuts.
    BOOL added = FALSE;
    for (int i = 0; i < 20 && !added; i++) {
        added = Shell_NotifyIconW(NIM_ADD, &icon);
        if (!added) Sleep(500);
    }
    if (!added) { error(L"트레이에 아이콘을 추가하지 못했습니다. 다시 실행해 주세요."); return 1; }
    SetTimer(hwnd, 1, 2000, NULL);
    if (!silent) openNews();
    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    CloseHandle(commands);  // EOF also stops the host if this process crashes.
    WaitForSingleObject(worker, 5000);
    CloseHandle(worker);
    if (SUCCEEDED(com)) CoUninitialize();
    CloseHandle(mutex);
    return 0;
}
