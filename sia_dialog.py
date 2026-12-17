"""Small native windows for Sia Downloader (tkinter, ships with Python).

ask_save()      -> IDM-style "Download File Info": name, size, Save As + Browse,
                   Start Download / Cancel.
choose_folder() -> pick the default download folder.

Each window runs in the calling thread; a lock keeps one open at a time.
"""
import os, threading
import tkinter as tk
from tkinter import filedialog, ttk

_lock = threading.Lock()
BLUE = "#2f6fed"


def _human(n):
    if not n:
        return "unknown"
    for u in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or u == "TB":
            return f"{n:.1f} {u}" if u != "B" else f"{int(n)} B"
        n /= 1024


def _front(root):
    root.attributes("-topmost", True)
    root.update_idletasks()
    w, h = root.winfo_width(), root.winfo_height()
    x = (root.winfo_screenwidth() - w) // 2
    y = (root.winfo_screenheight() - h) // 3
    root.geometry(f"+{x}+{y}")
    root.lift()
    root.focus_force()
    # stays on top until closed, like IDM, so it is never lost behind the browser


def ask_save(name, size, url, folder, what="", **_):
    """Returns (full_path, remember_folder) or None when the user cancels."""
    with _lock:
        result = {}
        root = tk.Tk()
        root.title("Sia Downloader - Download File Info")
        root.resizable(False, False)
        try:
            ttk.Style().theme_use("vista")
        except tk.TclError:
            pass

        pad = {"padx": 12, "pady": 4}
        head = tk.Frame(root, bg=BLUE)
        head.grid(row=0, column=0, columnspan=3, sticky="ew")
        tk.Label(head, text="New download", bg=BLUE, fg="white", font=("Segoe UI", 12, "bold"),
                 padx=12, pady=8).pack(side="left")

        ttk.Label(root, text="URL").grid(row=1, column=0, sticky="w", **pad)
        u = ttk.Entry(root, width=70)
        u.insert(0, url)
        u.configure(state="readonly")
        u.grid(row=1, column=1, columnspan=2, sticky="ew", **pad)

        ttk.Label(root, text="Save As").grid(row=2, column=0, sticky="w", **pad)
        path = tk.StringVar(value=os.path.join(folder, name))
        e = ttk.Entry(root, textvariable=path, width=70)
        e.grid(row=2, column=1, sticky="ew", **pad)

        def browse():
            cur = path.get()
            ext = os.path.splitext(cur)[1]
            p = filedialog.asksaveasfilename(
                parent=root, title="Save download as",
                initialdir=os.path.dirname(cur) or folder, initialfile=os.path.basename(cur),
                defaultextension=ext, filetypes=[(f"{ext[1:].upper()} file", f"*{ext}"), ("All files", "*.*")]
                if ext else [("All files", "*.*")])
            if p:
                path.set(os.path.normpath(p))
        ttk.Button(root, text="Browse…", command=browse).grid(row=2, column=2, sticky="w", padx=(0, 12))

        info = f"Size: {_human(size)}" + (f"     ·     {what}" if what else "")
        ttk.Label(root, text=info, foreground="#555").grid(row=3, column=1, sticky="w", **pad)

        remember = tk.BooleanVar(value=False)
        ttk.Checkbutton(root, text="Use this folder as the default from now on",
                        variable=remember).grid(row=4, column=1, sticky="w", **pad)

        btns = ttk.Frame(root)
        btns.grid(row=5, column=0, columnspan=3, sticky="e", padx=12, pady=(6, 12))

        def start(*_):
            p = path.get().strip().strip('"')
            if p:
                result["path"] = os.path.normpath(p)
                root.destroy()

        def cancel(*_):
            root.destroy()

        ttk.Button(btns, text="Start Download", command=start).pack(side="left", padx=4)
        ttk.Button(btns, text="Cancel", command=cancel).pack(side="left", padx=4)
        root.bind("<Return>", start)
        root.bind("<Escape>", cancel)
        root.protocol("WM_DELETE_WINDOW", cancel)
        _front(root)
        e.focus_set()
        e.icursor("end")
        root.mainloop()
        if "path" not in result:
            return None
        return result["path"], remember.get()


def done(path, size, **_):
    """IDM-style "Download complete" window. Returns True if the user ticked
    "Don't show this again"."""
    with _lock:
        root = tk.Tk()
        root.title("Sia Downloader - Download complete")
        root.resizable(False, False)
        try:
            ttk.Style().theme_use("vista")
        except tk.TclError:
            pass
        head = tk.Frame(root, bg="#2e7d32")
        head.grid(row=0, column=0, columnspan=2, sticky="ew")
        tk.Label(head, text="✓  Download complete", bg="#2e7d32", fg="white", font=("Segoe UI", 12, "bold"),
                 padx=12, pady=8).pack(side="left")
        pad = {"padx": 12, "pady": 4}
        tk.Label(root, text=os.path.basename(path), font=("Segoe UI", 10, "bold"),
                 wraplength=520, justify="left").grid(row=1, column=0, columnspan=2, sticky="w", padx=12, pady=(10, 2))
        ttk.Label(root, text="Saved to").grid(row=2, column=0, sticky="w", **pad)
        e = ttk.Entry(root, width=72)
        e.insert(0, path)
        e.configure(state="readonly")
        e.grid(row=2, column=1, sticky="ew", **pad)
        ttk.Label(root, text=f"Size: {_human(size)}", foreground="#555").grid(row=3, column=1, sticky="w", **pad)
        never = tk.BooleanVar(value=False)
        ttk.Checkbutton(root, text="Don't show this window again", variable=never).grid(row=4, column=1, sticky="w", **pad)

        btns = ttk.Frame(root)
        btns.grid(row=5, column=0, columnspan=2, sticky="e", padx=12, pady=(6, 12))

        def open_file(*_):
            try:
                os.startfile(path)
            except OSError:
                pass
            root.destroy()

        def open_folder():
            import subprocess
            subprocess.Popen(["explorer", "/select,", path])
            root.destroy()

        ttk.Button(btns, text="Open", command=open_file).pack(side="left", padx=4)
        ttk.Button(btns, text="Open folder", command=open_folder).pack(side="left", padx=4)
        ttk.Button(btns, text="Close", command=root.destroy).pack(side="left", padx=4)
        root.bind("<Return>", open_file)
        root.bind("<Escape>", lambda *_: root.destroy())
        _front(root)
        root.mainloop()
        return never.get()


def show_main():
    """No main window when the server runs on its own (Start Sia.bat)."""


def choose_folder(initial):
    with _lock:
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        p = filedialog.askdirectory(parent=root, title="Choose the default download folder",
                                    initialdir=initial, mustexist=False)
        root.destroy()
        return os.path.normpath(p) if p else None


if __name__ == "__main__":   # quick manual check
    print(ask_save("Example video [1080p H.264].mp4", 157286400, "https://www.youtube.com/watch?v=x",
                   os.path.expanduser("~\\Downloads\\Sia"), "1080p · MP4 · H.264"))
