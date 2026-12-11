# Rainforest

三十秒的短片：深夜，大雨，在雨林里走一段路，偶尔被闪电照亮。用 three.js 一帧一帧渲染，1920×1080，60 帧/秒，共 1800 帧。

*A thirty-second film: a walk through a rainforest at night, in heavy rain, now and then lit by lightning. Rendered offline with three.js (WebGL 2), 1800 frames at 1920×1080 and 60 fps, each the sum of 96 sub-frames. Plants and textures are CC0 scans, and every sound is a real recording; see [素材来源](#素材来源) for the credits.*

| | | |
|---|---|---|
| ![闪电照亮林子](docs/storm-3.5s.jpg) | ![板根大树](docs/tree-5.3s.jpg) | ![路上的积水](docs/puddle-9.3s.jpg) |
| ![林间空地](docs/clearing-16.7s.jpg) | ![近处的湿叶子](docs/leaves-20.4s.jpg) | ![抬头看树冠](docs/canopy-27.3s.jpg) |

## 运行

需要 Node 18 以上、Chrome 或 Edge，以及一块独立显卡（在 RTX 4060 Laptop 8 GB 和 NVIDIA L4 上试过）。没有要安装的依赖。

```sh
node tools/server.mjs
```

打开 http://localhost:8765 ，等一两分钟，左下角出现 `ready` 就好了。中间页面会有一阵没有反应，那是在预先算好叶片之间的碰撞。

页面不会自己播放。它像一台摄影机，要哪一刻就画哪一刻。在浏览器控制台里输入：

```js
await __take.still(5.3, 'try', 96)   // 第 5.3 秒，96 个子帧，存到 shots/take/try.jpg
```

## 渲染整部片子

**在自己的电脑上**，于控制台里依次执行。RTX 4060 Laptop 画一帧约 5 秒，整部要两个多小时。

```js
__take.go(() => __take.rollFilm({ n: 96 }))   // 1800 张画面，存到 shots/film/f/
__take.roll.i                                 // 看画到第几帧
__take.go(() => __take.cut())                 // 画完后合成 shots/film/rainforest.mp4，含声音
```

**在带 NVIDIA 显卡的 Linux 机器上**，成片就是这样渲的：Colab 的 L4，48 分钟。

```sh
sh cloud/setup.sh                    # Chrome、ffmpeg、显卡的 EGL 配置
node tools/server.mjs &
python3 cloud/render.py frames       # 画面，存到 shots/frames/
python3 cloud/sound.py               # 声音，存到 shots/film/sound.wav
python3 cloud/check.py shots/frames  # 查缺帧、镜头突跳和闪烁
python3 cloud/encode.py shots/frames shots/film/sound.wav rainforest
```

画面可以重复渲出，同一种显卡上几乎逐像素相同。声音则不会逐个采样相同：脚步每次随机挑一段录音，雷声的音高也会略有变化。

## 怎么做的

- **光。** 一帧由 96 个子帧相加而成。每个子帧只用一小块天空照明，有自己的阴影、快门瞬间和光圈位置，合起来就是柔和的天光、景深和运动模糊。`forest/light.js` `forest/render.js`
- **雨。** 空中约 25 万颗雨滴，外加 5.4 万颗从树冠落下的大水滴。每一颗都按透明水珠的折射来画，透过它看到的是身后的林子，不是一条白线。`forest/rain.js`
- **雨打叶子。** 镜头附近的 5314 片叶子各有重量和弹性，会积水，也会互相碰撞，以 1/480 秒为一步在开拍前算完。水滴落下、溅起水冠、叶片弯折、水从叶尖滴走，用的是同一组事件。`forest/touch.js` `forest/gl.js`
- **湿。** 叶面的水膜和水珠、树干上往下淌的水、泥地、积水的涟漪和倒影。`forest/shade.js` `forest/ground.js`
- **闪电。** 四次，两次是近处的闪电，两次是云里的闪光。雷声按距离除以 343 m/s 推迟。`forest/take.js`
- **镜头。** 步行的起伏是一条连续的曲线，行进速度和转头都经过很宽的平滑，没有急停急转。直线透视，没有鱼眼变形。`forest/take.js`
- **植物。** 16 个扫描模型，加上用扫描叶片拼出的棕榈、扇叶棕、野蕉、树蕨、灌木、藤本和树冠。`forest/scan.js` `forest/grow.js` `forest/set.js`
- **声音。** 17 段实地录音，没有合成音。`src/audio.js`

还有两处不够准确：约 2700 对叶片在静止时就互相穿插，没有分开；树冠滴水的密度（每平方米每秒约 110 颗大水滴）是按 60–100 mm/h 的暴雨估计的，不是实测值。

## 目录

| 位置 | 内容 |
|---|---|
| `film.html` `forest/` | 短片本身 |
| `sound.html` `src/audio.js` | 声音 |
| `src/layout.js` `src/mp4.js` | 随机数和噪声；写 MP4 文件 |
| `cloud/` | 在云端显卡上渲染、检查、编码 |
| `tools/server.mjs` | 本地服务器，也负责把画面存盘 |
| `tools/*.py` | 与 Colab 互传文件，拼图比对画面。传文件要用一个写着 `url` 和 `token` 的 json，不要把它提交上来 |
| `assets/` | 素材，每一类各有一份 `CREDITS.md` |
| `vendor/` | three.js r187 |

## 素材来源

作者、原始页面和许可逐项列在各自的 `CREDITS.md` 里。

| 素材 | 来源 | 许可 | 清单 |
|---|---|---|---|
| 16 个植物、枯木、石头的扫描模型 | [Poly Haven](https://polyhaven.com) | CC0 1.0 | [assets/models/CREDITS.md](assets/models/CREDITS.md) |
| 11 组贴图 | [Poly Haven](https://polyhaven.com)、[ambientCG](https://ambientcg.com) | CC0 1.0 | [assets/textures/CREDITS.md](assets/textures/CREDITS.md) |
| 17 段录音 | [Freesound](https://freesound.org) | 16 段 CC0 1.0，1 段 CC BY 4.0 | [assets/audio/CREDITS.md](assets/audio/CREDITS.md) |
| three.js r187 | [mrdoob/three.js](https://github.com/mrdoob/three.js) | MIT | [vendor/LICENSE](vendor/LICENSE) |

有一段录音必须署名，使用它或者使用成片的声音时请保留：

> “[Tropical Rain 1.wav](https://freesound.org/people/Doc%20Jon/sounds/420635/)” by Doc Jon, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Trimmed to remove the fade at the end, and mixed with other recordings.

## 参考

- Bhosale, Esmaili, Bhar, Jung (2020). [Bending, twisting and flapping leaf upon raindrop impact](https://doi.org/10.1088/1748-3190/ab68a8). *Bioinspiration & Biomimetics*. 叶片受击后的弯折、扭转和衰减
- 南光一樹 (2007). [樹冠における林内雨滴の形成メカニズムに関する研究](https://repository.dl.itc.u-tokyo.ac.jp/records/4299). 東京大学. 林下雨滴的形成
- Pinos, Latron, Nanko, Levia, Llorens (2020). [Throughfall isotopic composition in relation to drop size at the intra-event scale in a Mediterranean Scots pine stand](https://doi.org/10.5194/hess-24-4675-2020). *Hydrology and Earth System Sciences*. 林下雨滴的大小
- Nanko, Keim, Hudson, Ebato, Levia (2023). [Rainwater canopy flowpath estimated by raindrop measurements](https://doi.org/10.5194/egusphere-egu23-2558). *EGU General Assembly*. 雨水穿过树冠的路径
- 制作流程参考了 [@s045pd 的文章](https://x.com/s045pd/status/2130295153269350413)
