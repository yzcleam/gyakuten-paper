# Local data directory

`data/` 是 Paper Court 的本地运行数据目录。服务会在这里保存：

- 上传的原始 PDF；
- MinerU 解析结果与标准化论文 JSON；
- LLM 编译中间产物和最终 `case.json`；
- SQLite 数据库、任务状态和游戏进度；
- 通过页面保存的本地 LLM Provider 配置。

除 `cases/demo/` 中的可运行演示案件外，这些内容都被 `.gitignore` 排除。请勿将论文原文、API 密钥或本地生成产物强制提交到公开仓库。

如需将运行数据放到其他位置，可设置：

```dotenv
PAPER_COURT_DATA_DIR=/absolute/path/to/paper-court-data
```
