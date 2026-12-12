"""Read versioned snapshots and publish a state file while other readers finish."""
import os
from pathlib import Path


def open_snapshot(path):
    if os.name != 'nt':
        return path.open('rb')
    import _winapi
    import msvcrt
    # FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE.
    handle = _winapi.CreateFile(str(path), _winapi.GENERIC_READ, 7, 0, _winapi.OPEN_EXISTING, 0, 0)
    try:
        fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except OSError:
        _winapi.CloseHandle(handle)
        raise
    return os.fdopen(fd, 'rb')


def read_snapshot_bytes(path):
    with open_snapshot(path) as stream:
        return stream.read()


def replace_open_file(temporary, destination):
    """Publish one same-directory rename while readers retain the old file object."""
    import ctypes
    import _winapi
    from ctypes import wintypes

    name = str(destination.absolute())
    length = len(name.encode('utf-16-le'))
    class RenameInfo(ctypes.Structure):
        _fields_ = [('flags', wintypes.DWORD), ('root', wintypes.HANDLE),
                    ('length', wintypes.DWORD), ('name', wintypes.WCHAR * (length // 2 + 1))]

    # FILE_RENAME_REPLACE_IF_EXISTS | FILE_RENAME_POSIX_SEMANTICS.
    info = RenameInfo(flags=3, length=length, name=name)
    rename = ctypes.WinDLL('kernel32', use_last_error=True).SetFileInformationByHandle
    rename.argtypes = [wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD]
    rename.restype = wintypes.BOOL
    handle = _winapi.CreateFile(str(temporary), 0x10000, 7, 0, _winapi.OPEN_EXISTING, 0, 0)  # DELETE access
    try:
        if not rename(handle, 22, ctypes.byref(info), ctypes.sizeof(info)):  # FileRenameInfoEx
            raise ctypes.WinError(ctypes.get_last_error())
    finally:
        _winapi.CloseHandle(handle)


if __name__ == '__main__':
    import sys
    temporary, destination = map(Path, sys.argv[1:])
    replace_open_file(temporary, destination)
