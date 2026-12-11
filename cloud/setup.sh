#!/bin/sh
# Once, on a rented Linux machine with an NVIDIA card (tried on a Colab L4, Ubuntu 24.04). node and ffmpeg 6 or newer are expected to be there.
set -e
apt-get update -qq
which google-chrome >/dev/null || { wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && apt-get install -y -qq /tmp/chrome.deb; }
which ffmpeg >/dev/null || apt-get install -y -qq ffmpeg
pip install -q websocket-client opencv-python-headless numpy
# without this file EGL does not find the card, and Chrome quietly draws on the processor
mkdir -p /usr/share/glvnd/egl_vendor.d
echo '{"file_format_version": "1.0.0", "ICD": {"library_path": "libEGL_nvidia.so.0"}}' > /usr/share/glvnd/egl_vendor.d/10_nvidia.json
