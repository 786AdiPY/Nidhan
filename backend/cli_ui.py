"""
Terminal presentation for the `nirnay` CLI: colour, pixel wordmark + mark, intro animation, live status line.

Presentation only. Nothing here decides what happened in an investigation: the live status line shows
real counters and elapsed time supplied by the caller, and every animation is disabled automatically when the
stream is not an interactive colour terminal (pipes, CI, --json, NO_COLOR, NIRNAY_NO_ANIM=1).
"""
from __future__ import annotations

import atexit
import os
import shutil
import sys
import threading
import time
from typing import Callable, Iterable, Optional, Sequence, Union

# ---------------------------------------------------------------- palette (mirrors the web UI tokens)

PALETTE: dict[str, tuple[int, int, int]] = {
    "accent": (0x4F, 0x94, 0xFF),
    "soft": (0x8D, 0xB8, 0xFF),
    "cyan": (0x8C, 0xD9, 0xF2),
    "ink": (0xE6, 0xED, 0xF7),
    "dim": (0x7A, 0x86, 0x99),
    "ok": (0x5B, 0xD9, 0x8B),
    "warn": (0xF5, 0xC4, 0x51),
    "err": (0xFF, 0x6B, 0x6B),
}

Part = Union[str, tuple[str, str]]  # plain text, or (text, style) where style is "accent", "dim bold", ...


def enable_windows_vt() -> None:
    """Turn on ANSI escape processing in the Windows console (no-op elsewhere / when already on)."""
    if os.name != "nt":
        return
    try:
        import ctypes

        k32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        for std in (-11, -12):  # stdout, stderr
            h = k32.GetStdHandle(std)
            mode = ctypes.c_uint32()
            if k32.GetConsoleMode(h, ctypes.byref(mode)):
                k32.SetConsoleMode(h, mode.value | 0x0004)
    except Exception:
        pass


class Theme:
    """Colour decisions for one stream. Evaluated lazily so tests/pipes that swap sys.stderr behave."""

    def __init__(self, stream) -> None:
        self.stream = stream
        try:
            tty = bool(stream.isatty())
        except Exception:
            tty = False
        self.tty = tty
        self.on = tty and not os.getenv("NO_COLOR") and os.getenv("TERM", "") != "dumb"
        self.truecolor = self.on and (
            os.name == "nt"
            or (os.getenv("COLORTERM") or "").lower() in {"truecolor", "24bit"}
            or bool(os.getenv("WT_SESSION"))
            or (os.getenv("TERM_PROGRAM") or "") in {"vscode", "iTerm.app", "WezTerm", "ghostty"}
        )
        self.animate = self.on and not os.getenv("NIRNAY_NO_ANIM") and not os.getenv("CI")

    # -- escape builders
    def _rgb(self, rgb: tuple[int, int, int], bg: bool = False) -> str:
        r, g, b = rgb
        if self.truecolor:
            return f"\x1b[{48 if bg else 38};2;{r};{g};{b}m"
        idx = 16 + 36 * round(r / 255 * 5) + 6 * round(g / 255 * 5) + round(b / 255 * 5)
        return f"\x1b[{48 if bg else 38};5;{idx}m"

    def c(self, text: str, style: str = "") -> str:
        """Paint `text`. `style` = palette name optionally followed by 'bold' / 'dim'."""
        if not self.on or not style or not text:
            return text
        pre = ""
        for tok in style.split():
            if tok == "bold":
                pre += "\x1b[1m"
            elif tok == "dim":
                pre += "\x1b[2m"
            elif tok in PALETTE:
                pre += self._rgb(PALETTE[tok])
        return f"{pre}{text}\x1b[0m" if pre else text

    def join(self, parts: Iterable[Part]) -> str:
        out = []
        for p in parts:
            out.append(p if isinstance(p, str) else self.c(p[0], p[1]))
        return "".join(out)

    def cell(self, top: Optional[tuple[int, int, int]], bottom: Optional[tuple[int, int, int]]) -> str:
        """One terminal cell holding two stacked pixels (half-blocks)."""
        if top is None and bottom is None:
            return " "
        if not self.on:
            return "█" if top and bottom else ("▀" if top else "▄")
        if top is not None and bottom is None:
            return f"{self._rgb(top)}▀\x1b[0m"
        if top is None and bottom is not None:
            return f"{self._rgb(bottom)}▄\x1b[0m"
        if top == bottom:
            return f"{self._rgb(top)}█\x1b[0m"
        return f"{self._rgb(top)}{self._rgb(bottom, bg=True)}▀\x1b[0m"


# ---------------------------------------------------------------- pixel assets

# 5x9 bitmap face, identical to frontend/src/components/PixelText.tsx.
GLYPHS: dict[str, list[str]] = {
    "N": ["#...#", "##..#", "##..#", "#.#.#", "#.#.#", "#.#.#", "#..##", "#..##", "#...#"],
    "I": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
    "R": ["####.", "#...#", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#", "#...#"],
    "A": ["..#..", ".#.#.", "#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "Y": ["#...#", "#...#", ".#.#.", ".#.#.", "..#..", "..#..", "..#..", "..#..", "..#.."],
}

# The logo mark sampled from frontend/public/nirnay-logo.png (15x18, 4 blue tones, '.' = transparent).
MARK_ROWS = [
    "........121....",
    "......122223...",
    ".....011222233.",
    "....000..322233",
    "....001....3223",
    "....011...1.122",
    "....111.111.012",
    "..1.111.111.100",
    "011.111.111.110",
    "011.111.111.110",
    "001.111.111.10.",
    "210.121.111....",
    "221.1...110....",
    "3223....110....",
    "332223..000....",
    ".333232100.....",
    "..2332221......",
    "....221........",
]
MARK_TONES = [(0x1B, 0x3F, 0x9E), (0x2A, 0x57, 0xC8), (0x3D, 0x73, 0xE6), (0x6C, 0x9C, 0xFF)]

WORD = "NIRNAY"
MARK_W, MARK_H = 15, 18
GAP_W = 3
WORD_COLS = len(WORD) * 5 + (len(WORD) - 1)  # 35
WORD_ROWS = 9
CANVAS_W = MARK_W + GAP_W + WORD_COLS  # 53
CANVAS_H = MARK_H  # 18 pixel rows -> 9 terminal lines

Pixel = tuple[int, int, str, tuple[int, int, int]]  # x, y, kind ("mark"|"word"), base colour


def _hash(n: int) -> float:
    import math

    s = math.sin(n * 127.1 + 311.7) * 43758.5453
    return s - math.floor(s)


def _build_pixels(with_mark: bool = True) -> tuple[list[Pixel], int]:
    px: list[Pixel] = []
    x0 = 0
    if with_mark:
        for y, row in enumerate(MARK_ROWS):
            for x, ch in enumerate(row):
                if ch != ".":
                    px.append((x, y, "mark", MARK_TONES[int(ch)]))
        x0 = MARK_W + GAP_W
    y0 = (CANVAS_H - 10) // 2 if with_mark else 0
    cursor = x0
    for letter in WORD:
        g = GLYPHS[letter]
        for y, row in enumerate(g):
            for x, ch in enumerate(row):
                if ch == "#":
                    px.append((cursor + x, y0 + y, "word", PALETTE["ink"]))
        cursor += 6
    width = (CANVAS_W if with_mark else WORD_COLS)
    return px, width


def _compose(theme: Theme, pixels: Sequence[Pixel], width: int, height: int, colour_of: Callable[[int, Pixel], Optional[tuple[int, int, int]]]) -> list[str]:
    grid: dict[tuple[int, int], tuple[int, int, int]] = {}
    for i, p in enumerate(pixels):
        c = colour_of(i, p)
        if c is not None:
            grid[(p[0], p[1])] = c
    lines = []
    for y in range(0, height, 2):
        lines.append("".join(theme.cell(grid.get((x, y)), grid.get((x, y + 1))) for x in range(width)).rstrip())
    return lines


def banner_lines(theme: Theme, *, compact: bool = False) -> list[str]:
    """Static banner: pixel mark + pixel wordmark (compact: wordmark only)."""
    pixels, width = _build_pixels(with_mark=not compact)
    height = CANVAS_H if not compact else 10
    return _compose(theme, pixels, width, height, lambda i, p: p[3])


def plain_wordmark() -> str:
    """Monochrome wordmark for argparse --help (no escape codes)."""
    return "\n".join(banner_lines(Theme(_NullStream()), compact=True))


class _NullStream:
    def isatty(self) -> bool:
        return False


def _fits(width: int) -> bool:
    return shutil.get_terminal_size((80, 24)).columns >= width + 2


def show_banner(theme: Theme, subtitle: Sequence[Part] = (), tagline: str = "") -> None:
    """
    Print the logo to the theme's stream. Interactive colour terminals get a short dissolve-in with a blue
    scan line (the same motion language as the web wordmark); everything else gets the static banner.
    """
    out = theme.stream
    compact = not _fits(CANVAS_W)
    pixels, width = _build_pixels(with_mark=not compact)
    height = CANVAS_H if not compact else 10
    n_lines = height // 2
    order = [_hash(i + 1) * 0.55 + (p[0] / max(1, width)) * 0.35 for i, p in enumerate(pixels)]

    def frame(t: float, scan_row: Optional[int]) -> list[str]:
        def colour(i: int, p: Pixel) -> Optional[tuple[int, int, int]]:
            if t < order[i]:
                return None
            if t - order[i] < 0.10:
                return PALETTE["soft"]
            if scan_row is not None and p[2] == "word" and abs(p[1] - scan_row) <= 0:
                return PALETTE["accent"]
            return p[3]

        return _compose(theme, pixels, width, height, colour)

    def write(s: str) -> None:
        out.write(s)
        out.flush()

    if not theme.animate:
        write("\n".join(banner_lines(theme, compact=compact)) + "\n")
    else:
        write("\x1b[?25l")
        try:
            fps, dissolve, sweep = 40, 0.65, 0.25
            frames = int((dissolve + sweep) * fps)
            first = True
            for k in range(frames + 1):
                t = k / fps
                scan = None
                if t > dissolve:
                    scan = int(((t - dissolve) / sweep) * 12) - 1
                lines = frame(min(t, 1.2), scan)
                if not first:
                    write(f"\x1b[{n_lines}A")
                write("\n".join(lines) + "\n")
                first = False
                time.sleep(1 / fps)
            write(f"\x1b[{n_lines}A")
            write("\n".join(banner_lines(theme, compact=compact)) + "\n")
        finally:
            write("\x1b[?25h")
    if tagline:
        if theme.animate:
            write("\n")
            for ch in tagline:
                write(theme.c(ch, "dim"))
                time.sleep(0.007)
            write("\n")
        else:
            write("\n" + tagline + "\n")
    if subtitle:
        write(theme.join(subtitle) + "\n")


# ---------------------------------------------------------------- live status line

SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"


class LiveStatus:
    """
    A single animated status line pinned under the scrolling event log (stderr only).

    The spinner is the only synthetic element: the words and numbers come from `get_parts()`, which the caller
    fills from real events and a measured clock. Disabled (all methods become plain prints) when not interactive.
    """

    def __init__(self, theme: Theme, get_parts: Callable[[], Sequence[Part]]) -> None:
        self.theme = theme
        self.get_parts = get_parts
        self.enabled = theme.animate
        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._frame = 0
        self._drawn = False

    def _width(self) -> int:
        return max(20, shutil.get_terminal_size((80, 24)).columns - 1)

    def _draw(self) -> None:
        parts = list(self.get_parts())
        spin = SPINNER[self._frame % len(SPINNER)]
        plain = spin + " " + "".join(p if isinstance(p, str) else p[0] for p in parts)
        budget = self._width()
        if len(plain) > budget:  # clip on visible width, keep escape codes balanced by trimming parts
            keep, used = [], 2
            for p in parts:
                text = p if isinstance(p, str) else p[0]
                if used + len(text) > budget - 1:
                    text = text[: max(0, budget - 1 - used)] + "…"
                    keep.append(text if isinstance(p, str) else (text, p[1]))
                    break
                keep.append(p)
                used += len(text)
            parts = keep
        line = self.theme.c(spin, "accent") + " " + self.theme.join(parts)
        self.theme.stream.write("\r\x1b[2K" + line)
        self.theme.stream.flush()
        self._drawn = True

    def _clear(self) -> None:
        if self._drawn:
            self.theme.stream.write("\r\x1b[2K")
            self._drawn = False

    def _run(self) -> None:
        while not self._stop.wait(0.09):
            with self._lock:
                self._frame += 1
                try:
                    self._draw()
                except Exception:
                    return

    def start(self) -> None:
        if not self.enabled or self._thread:
            return
        self.theme.stream.write("\x1b[?25l")
        atexit.register(self._restore_cursor)
        with self._lock:
            self._draw()
        self._thread = threading.Thread(target=self._run, name="nirnay-status", daemon=True)
        self._thread.start()

    def _restore_cursor(self) -> None:
        try:
            self.theme.stream.write("\x1b[?25h")
            self.theme.stream.flush()
        except Exception:
            pass

    def line(self, text: str) -> None:
        """Print one log line above the status line."""
        with self._lock:
            self._clear()
            self.theme.stream.write(text + "\n")
            self.theme.stream.flush()
            if self._thread:
                self._draw()

    def stop(self) -> None:
        if self._thread:
            self._stop.set()
            self._thread.join(timeout=1)
            self._thread = None
        if self.enabled:
            with self._lock:
                self._clear()
                self._restore_cursor()
