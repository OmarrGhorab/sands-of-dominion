# Source this. Toolchain locations for the offline asset pipeline (Linux). Override any variable to move a tool.
export BLOODSHOT_HOME="${BLOODSHOT_HOME:-$HOME/.local/share/sod/bloodshot}"
export BLOOD_CC="${BLOOD_CC:-$(command -v clang-20)}"   # Bloodshot needs C23 #embed: clang 19 or newer
export WGPU_HOME="${WGPU_HOME:-$HOME/.local/opt/wgpu-29}"
export BLOODSHOT_TRACE="${BLOODSHOT_TRACE:-cpu}"
# The launcher links against the system FFmpeg, so the system one must come first.
export PATH="/usr/bin:$PATH"
