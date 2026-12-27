# TeXScholar 开发约定

本仓库的临时诊断、单测直跑、回归、打包和界面测试统一使用仓库下的 `temp/latex-writing-checks/<运行编号>/`。本机绝对根为 `D:\GitRepo\texscholar\temp\latex-writing-checks\`。仓库外的辅助脚本和 Codex 直接执行的命令也遵守同一规则。

- 分组和单测都从 `python -B -X utf8 scripts/check.py --group ...` 启动，单测参数放在 `--` 后。并行任务用不同编号，不复用别的运行的样本、用户配置或日志。
- 新写临时脚本前用 `scripts/check.py --prepare` 取得运行目录，脚本放在该目录的 `scripts`，使用同一编号通过 `--exec` 启动。不要用脚本所在位置、当前目录或系统临时目录推断输出位置。不要在运行器外另行重定向到盘符根目录。
- 日志、样本、模拟用户目录、临时文件、隔离界面配置与构建产物分别进入 `logs`、`fixtures`、`home`、`tmp`、`vscode` 和 `build`。只给测试进程及其子进程设置环境。界面测试沿用 OpenSkydive 隔离宿主，不直接启动 VS Code。
- 写入前核验路径，拒绝越界、盘符根目录、相对输出、路径穿越和链接重定向。出错就停止，不回退到当前目录。不修改真实用户配置、正式插件数据或系统环境，不自动清理旧目录。

命令示例和环境变量见 [开发说明](DEVELOPMENT.md#本地测试与临时目录)。
