# FoilLab RC2.2　离线使用

直接打开 `FoilLab_2_RC2_2.html`。无需安装、联网、启动服务或加载外部 CSV。默认是经典航行。进入「直航研究 → 参数对比」，先读名义结果，再试后翼作用点或升力双变。可切换控制器估计，运行「对比并细化」并导出。设计矩阵限定静水直航 2.60 m/s、41.7 kg，四自由度加动子，未实船辨识。其他速度使用原 R 页。

先看 `FoilLab_RC2_2_物理审计与验收.md` 的操作表和数值结论。旧版说明及旧版 HTML 是历史证据，保留原版本号。Excel 请先读 `excel/导入说明.md`，保留数值原文优先用同目录文本工作簿。新 CSV 和工作簿仍需在目标 Windows 机器复核。

## 文件导航

| 位置 | 用途 |
|---|---|
| `docs/收支审计.md`、`docs/定速配平.md`、`docs/参数溯源.md` | 收支方程与单位、根选择与可行性、论文页码与模型假设 |
| `research/`、`results/RC21/`、`results/R/` | 冻结 RC1、RC2.1 旧单页及历史记录、原 R 三速度六档原表与公共轨迹 |
| `src/`、`tools/`、`tests/` | 页面与独立情景引擎、计算与比对脚本、自动化回归。情景模型由 `variant.cjs` 按固定源码生成 |
| `results/balance/` | 名义收支、原生步端点统计、120 Hz 重放及 10 Hz 指令分配 |
| `results/sensitivity/` | design 参数表、details 全配置与转换序列、runs 每种情景的 480 Hz 摘要、grid 网格差、deep 追加六档、traces 对齐轨迹 |
| `results/effects/` | 单因素、双因素、六因素角点对照与控制器估计差。所有结果都是模型生成 |
| `results/acceptance.txt`、`results/repeat.log`、`results/comparison-rc21.json` | 联合回归、原 R 数值复验、经典子页和冻结脚本比对 |
| `results/verify-matrix.json`、`results/verify-all-grids.json`、`results/negative-matrix.log` | 包内轨迹核查、另一次全档保存核查及故障注入 |
| `excel/`、`results/csv-compat.json`、`results/xlsx-check.json` | CSV 副本、文本工作簿与两种检查记录 |
| `results/provenance.json`、`SHA256SUMS` | 原项目与输入指纹、交付目录逐文件摘要 |

## 复现与验收

以下命令在解压后的 FoilLab_RC2_2 目录执行。复算使用已有 Node.js 和 Python 3 标准库。环境为 Linux x64 6.18.64、Xeon Platinum 8573C、Node v24.24.0、V8 13.6.233.17-node.66、Python 3.12.16，计算以 JS 双精度执行。四个工作线程一次生成主矩阵和默认轨迹用时约 56.05 s，包含写盘。此值不能预测浏览器帧率。新目录必须不存在。校验命令使用现有 GNU 工具，可按平台选用。

先做只读检查。构建脚本无参数时从单页提取经典源文件，核对原文件摘要，重建单页并在内存逐字节比较。Python 默认只重算包中提供的 218 条轨迹。

~~~sh
sha256sum --quiet -c SHA256SUMS
node tools/build.cjs
node tools/compare-rc21.cjs
node tests/all.cjs --full
python3 tools/check_tables.py results/R
python3 tools/verify-matrix.py results/sensitivity
python3 tools/csv-compat.py
python3 tests/check-xlsx.py excel/FoilLab_RC2_1_原始工况.xlsx
~~~

再做独立复算。下列命令写新目录。最后的负向测试在临时目录中修改副本，应拒绝 15 种异常。末尾两条 diff 在本环境预期没有数值文件差异。其他运行时如遇末位差异，应按报告容差核对轨迹和事件，再检查模型与时钟。

~~~sh
node tools/variant.cjs > new-variant.js
cmp new-variant.js src/scenario-craft.js
node tools/balance.cjs new_balance
node tools/refine.cjs new_RC21
python3 tools/check_tables.py new_RC21
node tools/matrix.cjs new_matrix 4
python3 tools/verify-matrix.py new_matrix
node tools/effects.cjs new_effects new_matrix
node tools/deep-scenarios.cjs > deep_again.json
python3 tests/matrix-negative.py
diff -qr --exclude=environment.json results/R new_RC21
diff -qr results/effects new_effects
~~~

追加六档脚本以包内 details 选取情景，逐档重新积分。若需要独立检查所有网格对，请另存三档全部 654 条轨迹。建议给所有复算预留约 2 GB 空间。

~~~sh
node tools/matrix.cjs new_all 4 --all-grids
python3 tools/verify-matrix.py new_all
cmp results/sensitivity/runs.csv new_all/runs.csv
cmp results/sensitivity/grid.csv new_all/grid.csv
~~~

全档核查预期为 654 条轨迹、3,139,854 个采样时刻、13,734 个跨网格统计值。默认随包核查为 218 条轨迹、1,046,618 个时刻，不能重算未打包的细档轨迹。两种检查都要求 654 对网格的摘要通过。所有门槛用于这组离散工况，未覆盖连续参数空间、真实海况或接近阈值时的毫秒级定时。浏览器、Windows Excel 与实船是三项独立的后续验收。
