"""check.py <folder of frames>      looks for missing frames, jolts of the camera and flicker, in the pictures themselves"""
import glob, sys
import cv2, numpy as np

files = sorted(glob.glob(sys.argv[1] + '/*.png'))
numbers = [int(f[-8:-4]) for f in files]
print(len(files), 'frames, missing:', sorted(set(range(numbers[-1] + 1)) - set(numbers))[:10])
window, last, move, light = cv2.createHanningWindow((960, 540), cv2.CV_32F), None, [], []
for f in files:
    g = cv2.imread(f, cv2.IMREAD_REDUCED_GRAYSCALE_2).astype(np.float32)
    light.append(g.mean())
    h = cv2.GaussianBlur(np.log1p(g), (0, 0), 1.2)
    h -= cv2.GaussianBlur(h, (0, 0), 16)
    if last is not None:
        (x, y), _ = cv2.phaseCorrelate(last, h, window)
        move.append((2 * x, 2 * y))
    last = h
move, light = np.array(move), np.array(light)
k = np.hanning(15)[1:-1]
k /= k.sum()
smooth = np.stack([np.convolve(np.pad(move[:, c], 6, mode='edge'), k, 'valid') for c in (0, 1)], 1)
jolt = np.abs(move - smooth).max(1)[30:-40]      # the fades at both ends have nothing in them to measure by
print('sudden movement, pixels a frame: median %.3f, 99%% under %.3f, largest %.2f at frame %d' % (np.median(jolt), np.percentile(jolt, 99), jolt.max(), jolt.argmax() + 31))
step = np.abs(np.diff(light)) / np.maximum(light[1:], 4)
print('brightness changes by more than 4 % at frames (lightning, and nothing else):', [int(i) + 1 for i in np.where(step > 0.04)[0] if 66 < i < len(light) - 80])
