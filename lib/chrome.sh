# Shared headless-Chrome resolution for the bin/ tools. Source this, call resolve_chrome,
# then launch with launchChrome from lib/chrome.mjs, which reads what this exports.
#
# Prefers chrome-headless-shell over full Chrome for Testing. On macOS 26, full Chrome's
# "new" headless mode stops producing frames on some builds: everything that needs one --
# Page.captureScreenshot, clicking an element, elementHandle.evaluate -- times out even on a
# trivial static page, while a plain page.evaluate keeps working, so the failure reads as a
# bug in the page under test.
#
# Cause unknown. Chrome version is the only discriminator found: 148 hangs 3/3 and 150
# succeeds 3/3 under identical conditions (measured 2026-08-06). An earlier note here blamed
# the macOS keychain and GPU compositor being unavailable in a GUI-less ssh context; that is
# wrong, since the machine had a logged-in console session throughout and a newer Chrome
# works there anyway. chrome-headless-shell has never shown the hang on any version, which
# is why it is preferred; upgrading past Chrome 148 also avoids it.
#
# Last resort is a system Chromium (Linux servers with no puppeteer download). The snap
# Chromium on Ubuntu has no headless-shell mode and, confined, cannot see puppeteer's
# /tmp profile or any dot-folder in $HOME, so it gets full headless and a profile under a
# plain home folder. It cannot open file:// pages under either.
#
# Exports:
#   CHROME_PATH          binary to pass as puppeteer executablePath
#   CHROME_HEADLESS_MODE 'shell' (chrome-headless-shell) or 'full' (any other Chrome)
#   CHROME_PROFILE_BASE  folder a profile must live under, or empty for puppeteer's default
resolve_chrome() {
  local os arch v candidate
  local shell_dir="$HOME/.cache/puppeteer/chrome-headless-shell" chrome_dir="$HOME/.cache/puppeteer/chrome"
  CHROME_PROFILE_BASE=""
  export CHROME_PATH CHROME_HEADLESS_MODE CHROME_PROFILE_BASE

  if [ -n "${CHROME_PATH:-}" ] && [ -x "$CHROME_PATH" ]; then
    case "$(basename "$CHROME_PATH")" in
      chrome-headless-shell) CHROME_HEADLESS_MODE="shell" ;;
      *) CHROME_HEADLESS_MODE="full" ;;
    esac
    _chrome_profile_base
    return 0
  fi

  case "$(uname -s)" in
    Darwin) os="mac"; if [ "$(uname -m)" = "arm64" ]; then arch="mac-arm64"; else arch="mac-x64"; fi ;;
    *) os="linux"; arch="linux64" ;;
  esac

  # Newest unpacked build: the cache also holds the downloaded .zip beside each build
  # directory, and picking the archive yields a nonsense path.
  _chrome_newest() { ls "$1" 2>/dev/null | grep "^$os" | grep -v '\.zip$' | sort -V | tail -1; }

  CHROME_PATH=""
  v="$(_chrome_newest "$shell_dir")"
  candidate="$shell_dir/$v/chrome-headless-shell-$arch/chrome-headless-shell"
  if [ -n "$v" ] && [ -x "$candidate" ]; then
    CHROME_PATH="$candidate"; CHROME_HEADLESS_MODE="shell"; return 0
  fi

  v="$(_chrome_newest "$chrome_dir")"
  if [ "$os" = mac ]; then
    candidate="$chrome_dir/$v/chrome-$arch/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
  else
    candidate="$chrome_dir/$v/chrome-$arch/chrome"
  fi
  if [ -n "$v" ] && [ -x "$candidate" ]; then
    CHROME_PATH="$candidate"; CHROME_HEADLESS_MODE="full"; return 0
  fi

  for candidate in /usr/bin/chromium-browser /usr/bin/chromium /usr/bin/google-chrome /usr/bin/google-chrome-stable; do
    if [ -x "$candidate" ]; then
      CHROME_PATH="$candidate"; CHROME_HEADLESS_MODE="full"; _chrome_profile_base; return 0
    fi
  done

  echo "Headless Chrome not found. Run: npx puppeteer browsers install chrome-headless-shell" >&2
  return 1
}

# Chrome outside puppeteer's cache may be a confined snap: give it a profile it can reach.
_chrome_profile_base() {
  case "$CHROME_PATH" in
    "$HOME"/.cache/puppeteer/*) CHROME_PROFILE_BASE="" ;;
    /usr/bin/*|/snap/*) CHROME_PROFILE_BASE="$HOME/chromium-test-profiles" ;;
    *) CHROME_PROFILE_BASE="" ;;
  esac
}
