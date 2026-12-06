# 问题审核能力对照执行记录

### CC 接收事务换行保护（已发行安装）

CC 及 CC-R1 已通过集中复审。唯一构建源码 `4e5ac6070c3713ede22b191598dc828663536dea`；远端 master、上一发行及安装登记、目标标签和输出预核通过。版本与运行资源闭包、七项发行工具检查、专属 FakeHost、精确虚构项目及非默认端点下 MCP stdio 初始化／列工具／读取上下文均 exit 0。正式构建仅一次且 exit 0；源码包内容逐项与该提交一致，VSIX 运行资源与源码包对应，三个历史未跟踪根未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/CC122-*`。

发行资格准备时首次命令因工作目录尚未创建而未能启动（系统错误 267），随后先创建该目录再正常执行；没有启动构建。目标 Release 预核返回 not found，符合目标空缺预期。

附注标签 `v0.9.122` 指向该构建源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.122) 恰三附件且 API 摘要与本地一致：VSIX `6390dcfca7a987a1421e3267d5b6421a45226faf551f0ea3fc9807caa5d3f771`，源码包 `3ae8d5df35da2b4679e4a7350eb490523e18477478f775cdabc415001bdd9cb4`，SHA256SUMS `4bac0ef82e03194afeeb072b9b1dddcdeacbd6d2e689e5a89a41086f3c882c7c`。Stable CLI 无 force 安装同一 VSIX exit 0；CLI、manifest 与 extensions.json 核对 0.9.122、source=vsix、pinned，安装时有 Node DEP0169 警告。活动宿主及 MCP 未重载，是否已加载新版未知。

CC-R1：确定换行不可应用且尚未建立事务时，以 `transaction_invalid_eol_before_start` 明确标识；列表和审核目录不会将其当作结果未知，也不会自动重试，待审项可再次显式接收。当前文件和完整目标都有明确单一换行而二者不同时同样在事务前拒绝；无换行时不推定编辑器设置。批量接收按文件复用已判定换行，宿主及并发保护不变。`CCR1-eol-9c61` 列表、目录红测 2 项 exit 1，修复后 Node 受影响 28 项及隔离 Python 23 项 exit 0，覆盖非法错误回执仍属未知、后续合法接收、公开命令错误码及源／状态未变；日志保留。旧事务仍未恢复。

虚构 LF 回复稿经公开接收命令及实际宿主事务预检复现旧候选 CRLF 导致写入前拒绝，并留下事务意图。新候选按目标文件换行保存；旧候选在实际接收时按目标换行应用，保留版本、方案以及实际接收文本，锚点、已接收内容和备份投影使用同一结果。事务结果若含混合或编辑器不支持的换行，在写入事务记录前明确拒绝。既有来源、版本、编辑缓冲与并发保护不变。

证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/CC-fictional-eol-4d2a`：公开命令旧代码受控复现 exit 1；受影响 21 项 exit 0，覆盖新旧候选、跨文件 LF／CRLF 方案、锚点与投影、事务前拒绝、依赖、批量、批注范围和旧迁移规则。初次夹具沿用 Windows 自动 CRLF 后再次替换造成 `CR CR LF`，以及新建固定块后未建立备份基准，相关失败与修正均留存；原始旧代码失败不归因于这些夹具问题。真实 VS Code 宿主仅使用代码预检的虚构适配器，未操作用户窗口或稿件。

已存在的非法事务尚无经证明可安全重建先前完整状态的恢复方案；升级只防类似新事务中断，不能声称现场已恢复或重放接收，未对真实现场执行恢复。未重载用户窗口或 MCP。

### CB 批量接收等待诊断（已发行安装）

通过虚构项目的公开批量命令和宿主测试桥复现两个问题：自动同步写入完成后，已排队的批次仍等只读刷新结束；已取消批次若已获得队列轮次但卡在只读预检，旧代码仍占住后续队列。现在同步写入判定完成时结算等待结果，后续批次仍按原流程重核范围、版本及内容；同步失败或范围过期仍不放行。取消未开始写入的批次时，仅在前序写入已释放后释放其等待轮次，旧只读结果返回或报错时优先保留取消。前序真实写入未完成时后续不能越过；未知结果处理及写入排他不变，不自动重放或新增超时。同步写入已完成但刷新失败时明确区分。

`CB-red2` 已取消预检阻挡后续批次 exit 1；`CB-r1-red` 从列表和审核页两种入口在同步写入放行前排两批，刷新受门闩阻挡时均无接收写入，exit 1。修复后 `CB-r1-green` 定向 13 项 exit 0。`CB-r1-regression` 322 项中 320 项通过、两项等待断言失败；`CB-r1-retry` 两项单独复验 exit 0，首败原因未确定，原日志保留。同步写入完成后刷新出现类似写锁的错误只报告刷新失败，不重排同步；`CB-r1-refresh` 相关四项 exit 0。个人规模性能用例未运行。早期 `CB-red1` 迟到通知测试使用了与本机 Stable 实际同步调用不符的测试桩，其失败不能证明产品可达或解释现场，相应分支已撤回。完整证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/CB-*`；用户现场同因与否未知，未接触用户窗口、真实论文或审核状态。

集中复审最终补跑 `CB-final-review-413855fe`，受影响宿主及审核页 322 项 exit 0；首轮失败仍保留且原因未知。

### CB 0.9.121 正式交付

唯一版本源码 `bb11a85fca765ed9ffd9712bc7834f7e6a64e3ea`，预核远端 master 与冻结候选一致、上一安装登记为 0.9.120，目标标签、Release 和输出均不存在。发行资格、七项发行工具检查及 FakeHost、精确虚构根、非默认管道下隔离 MCP stdio 初始化、列工具和读取上下文均 exit 0；唯一正式构建 exit 0，源码包成员与提交逐字节一致，运行资源入包，三个历史未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/CB121-*`。

附注标签 `v0.9.121` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.121) 三附件 API 摘要与本地一致：VSIX `2d016dc231e116c73b813b9521c9cdc5f132c808c3172f0aa5f62f8e5adec4da`，源码包 `f7b9950a65dc56304dafc17ee775c15f5b528390ec28aea5c323a6ab7442bd1d`，SHA256SUMS `2d5898007586ebf32a887956ba7caa115f0f497c4c4788a27696b8136805fcaa`。Stable CLI 无 force 安装同一 VSIX exit 0，CLI、manifest 和 extensions.json 核对为 0.9.121、source=vsix、pinned；stderr 有 Node DEP0169 警告。未重载活动宿主或 MCP，加载状态未知；用户现场等待原因及旧任务是否接收未知。

### CA 简化最终审核交接（已发行安装）

按用户新要求，默认可编辑启用项交由 AI 逐条对照当前生效的写作和审核 SKILL 及适用章节；无法读取须说明缺项，不把未检查当符合。保留终稿完整性和其他启用要求。最终审核仅准备任务附件并沿用已配置的 Agent 交接目的地，不再选 SKILL、报告或证据，不生成本地审核报告或要求导入；有状态和空态均保留入口，独立 `inspect_final_review` 兼容入口不变。未确认可用批注写入入口和准确范围时，AI 在回复中给带位置的批注，不冒称写入或将 AI 意见作为作者留言；不自动修改既有内容或决定。

`CA-simple-final-node` 受影响组 320 项中 316 通过、4 项失败，原因为新增夹具错误传入空态会话值及拦截正常源码打开；`CA-simple-final-node2` 修正后无状态两项通过，有状态两项因夹具将所有配置项覆盖为交接目的地而失败；`CA-simple-final-node3` 修正配置桩后四项均通过，覆盖有／无状态、规则启用／停用、任务附件、无报告入口及虚构源码和状态不变。其后补充安全登记提示与默认规则断言，`CA-simple-final-node4` 定向 11 项 exit 0；其余有效检查复用首轮 316 项。个人规模性能用例未运行。日志保留在 `D:/latex-writing-checks/review-pdf-insertion-20261201/CA-simple-final-node*`。未调用真实 Agent，宿主消息通过测试适配器，未接触用户窗口或论文。

集中复审后补回交接边界：不调用外部服务或上传论文材料，不自动编译。`CA-R1-node` 四项有／无状态及规则开关定向检查 exit 0。

### CA 0.9.120 正式交付

唯一版本源码 `f7d9835cb48c10c74091bbd2f314417f82d00ccf`，预核远端 master 和上一安装登记一致，目标标签、Release、输出均不存在。发行资格、七项发行工具检查及 FakeHost、精确虚构根、非默认管道下隔离 MCP stdio 初始化、列工具和读取上下文均 exit 0；唯一正式构建 exit 0，源码包成员与提交逐字节一致，运行资源入包，三个历史未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/CA120-*`。

附注标签 `v0.9.120` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.120) 三附件 API 摘要与本地一致：VSIX `2c8a7e3c06c9e032ea0e4545d7d3daad59335d4fa7969b5b5422d6d2c9f9865e`，源码包 `86fbad1a08c7c17d0d758907cd67f71085ea1f3062a241eb04a174ce3baee272`，SHA256SUMS `534bad533a9b1547ef37d8a7bfa1f7a2fbee29802b3727bc06a7dba45a4016ff`。Stable CLI 无 force 安装同一 VSIX exit 0，CLI、manifest 和 extensions.json 核对为 0.9.120、source=vsix、pinned；stderr 有 Node DEP0169 警告。未实测真实 Agent，未重载活动宿主或 MCP，加载状态未知。

现任唯一执行者 local/01a24a8e-faa7-77a2-9b0b-5c8151fd91d7 接替已停写并释放全部租约的 local/01a2429e-e6b1-7321-baf5-ccc03c1aaf74；自身 gpt-6.1-terra/high 实核 match/continue，旧聊天已结束并归档。结案后归还全部租约。

### BY、BZ 0.9.119 正式交付

BY、BZ 及返修通过集中复审，唯一版本源码 `6c6542fb8ae17f1958e4f9712929fd3915e148f3`。预核远端 master、上一发行与安装登记，目标标签、Release、输出均不存在；发行资格、七项发行工具检查及专属 FakeHost、精确虚构根、非默认管道下真实隔离 MCP stdio 初始化、列工具和读取上下文均 exit 0。唯一正式构建 exit 0，源码包成员与提交逐字节一致，必需运行资源入包，三个历史未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BYBZ119-*`。

附注标签 `v0.9.119` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.119) 三附件 API 摘要与本地一致：VSIX `6ae8381d5f7771d82877866804faffafe26ba8a425ee43ce9123533e65ab2451`，源码包 `49af6fa1932e45214a251c118ead2db7a53c79d583be4d3dc9d7b329ee4ef53f`，SHA256SUMS `d344fbf8ecff4ab41da13daaa77a1bac38313a2b0cbe9073f56e3d0a09932f07`。Stable CLI 无 force 安装同一 VSIX exit 0，CLI、manifest 和 extensions.json 核对为 0.9.119、source=vsix、pinned；stderr 有 Node DEP0169 警告。未实测真实 Agent 或用户 Stable 完整链，未重载活动宿主或 MCP，加载状态未知。原失败及误删重建的真实失误保留于下文。

### BY-R3 具名章节的继续展开（已发行安装）

所选 SKILL 根内按链接所在文件解析相对路径，递归展开具名章节，按文件及章节去重并限制真实路径在所选根内；设置、历史和模板等条件路线及根外、外部或缺失来源仍列为未检查。独立清单在报告导入时补齐被省略的二级条款，Agent 自行决定其适用性。只读扫描本机 sci-paper-writing 得到 448 项候选，摘要、标题、引言、相关工作、方法、实验、讨论和结论均已纳入；不代表这些条款已审核。

`BY-r3-green` 定向 Node 清单和报告测试 2 项、审核入口 3 项及实际 SKILL 扫描均 exit 0，覆盖二级引用、回链、越界和漏项；首次 `BY-r3` 的 Node exit 1 因夹具未以空行分隔预期段落，调整夹具后通过，原日志保留。复用先前隔离 MCP 与离屏产品页证据；未实测用户 Stable 或真实 Agent。

本轮编辑时曾误用补丁删除后立即重建同一已跟踪文件 `src/final_review_skill.js`，违反了本轮不删除文件的约束；原版本仍在 Git，现有文件已恢复并纳入 diff，未删除其他文件。

### BY-R2 独立 SKILL 清单及本地证据（已发行安装）

作者可选实际生效的一个或多个 SKILL 目录；本地只读取其 SKILL.md 和直接具名本地 Markdown 章节，按段落／多行条目记录源文件、起止行与版本，代码块跳过，适用性由 Agent 判断。条件性的首次写作、初始化和备份路线不自动展开；未选择、缺失、外部或章节内未展开的引用明确列为未检查。初查和交接提供同一独立清单；导入时重新从所选来源生成，即使 Agent 少报一条也补成未检查，不依赖其自报清单判断覆盖。后续内容变动的新条目亦未检查，来源版本变化使旧结论失效。

导入时作者可额外选择本地文本、表格或日志证据，按精确选定路径读取并核对版本及行号；未选资料不读取。证据不足保留原判断和理由，即使部分资料不可验证；过期 PDF 或无法证明其对应现稿的页码保留 Agent 原判断和位置，产品状态为未检查。虚构 SKILL 两条少报一条、跨行条款、具名章节、未展开来源、选定 CSV、证据及规则变动、过期 PDF 均有定向验证；真实本机 sci-paper-writing 根只读扫描，错误猜测旧路径首次 exit 1 后按实际目录扫描 exit 0。`BY-final/node-r3` 首次 321/322，既有源码同步等待断言失败；该项单独通过，`node-r4` 串行文件执行 322 项 exit 0，原失败日志保留。实际产品离屏按钮及导入消息通过，宿主为适配器，未声称真实 Stable 或 Agent 已执行；未读真稿、未改审核状态、未联网或清理。

### BZ-R1 批量 PDF 冻结资产复用（已发行安装）

同一次批处理按需采集一次只读原始资产映射，四目标共用原始字节，各自仍独立生成正式／审核投影、缓存、差异和产物，最终按原有规则核对所有捕获资产；单份预览仍独立采集。采集错误由每个受影响目标如实报告，不改变项目队列或缓存锁。`BZ-r1/red` 的确定性测试旧实现 exit 1，最终三项 exit 0，覆盖四目标共用同一不可变映射、每资产采集一次、错误传播和其他目录独立。严格隔离的真实四目标 TeX 与 PDF、SyncTeX、导航及虚构正文校验 exit 0；采集后修改虚构源码，四目标均拒绝且先前三类产物逐字节不变 exit 0。`BZ-r1-single` 真实单份预览独立采集并发布 exit 0。为避免清理，真实测试仅将已有缓存清理设为空操作。未测速、未触用户论文或窗口。

### BY-R1 终稿报告导入与引用初查（已发行安装）

审核页可导入 Agent 的结构化 JSON 规则清单及结果，并由作者选择实际生效的 SKILL 根目录；核对每项 SKILL 来源文件版本及原文行、当前启用的项目／个人要求与现稿文件版本，再以五种状态逐条展示。当前启用规则遗漏结果自动列为未检查；未提供 SKILL 清单、来源不可核或证据变化均不算通过，SKILL 具体条款由 Agent 提取，覆盖完整性仍须核对。精确现稿源码行可点击；当前不能独立验证 PDF 页码及其他材料与现稿的关系，相应结论保守标为未检查。手动重查继续按规则 ID 和实际证据版本执行，不自动继承旧结论。

本地只读初查增加未在确认源中找到的标签，以及未在文档目录／项目根找到的字面图像和文献资源线索；自定义路径、动态定义和真实文献键仍需核查，标为证据不足或未检查。`BY-r1-no-state` 及 `BY-final` 的真实隔离 MCP 分别验证有／无状态源码、规则数据库及审核状态字节未变；虚构多章节的缺标签、缺资源和正常 N/A 对照及实际行号通过。无状态和有状态的公开导入消息验证五状态、缺项及源码不变，离屏实际产品页面点击导入并打开报告（宿主适配器）；来源伪造、来源缺失、证据变化和陈旧 PDF 均不算通过。`node-r1` 首次 320/321，目录接收旧锁测试等待断言失败；该项单独复验及完整 `node-r2` 321 项 exit 0，首败日志保留，未断言失败根因。Python 定向 exit 0；证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BY-final` 和 `BY-r1-no-state`。未在真实 Stable 或用户论文验证，也未调用真实 Agent 或宣称其已完成审核。

### BZ 更新全部 PDF（已发行安装）

公开审核页更新入口的确定性检查先在旧实现得到四次构建前旧 PDF 读取、四次构建后读取，断言 exit 1；手动更新不使用前者，现在跳过，仅在构建后按原身份和摘要校验。打开全部仍先验证旧产物并只补缺，最终验证、批次/项目防失效及错误反馈不变；相关三项 Node exit 0。

`BZ-pdf` 虚构无状态项目经真实 Python 四目标批处理，以门闩确认四任务同时进入，再调用真实预览、TeX 编译和发布；四份 PDF、SyncTeX、导航均存在，PDF 正文和导航对应各自虚构文档，exit 0。为遵守不清理约束，测试中仅将已有缓存清理替换为空操作；未验证真实候选的该轮编译，沿用以前已验收覆盖。现有 Python 每目标独立冻结和校验源码，本批未改共享快照或扩大工作线程；同项目任务仍按既有队列串行，现场等待或主要耗时来源未知。未运行性能测试或接触用户窗口和论文。

### BY 终稿审核交接与完整性初查（已发行安装）

默认完整性规则单列并允许明确编辑；内置来源、项目覆盖及原条目可见。实际已确认的正文、回复和章节仍只读：本地仅对少量待办、占位和空资源参数给出带文件行号的疑似线索，屏蔽嵌入式审核状态，不能把无命中作为通过。报告明确列出尚未检查的 SKILL、问题闭环、证据、资源、版面及语义；逐条五种结论、规则来源及版本、证据和位置、冲突及未检查原因由用户手动交接后的 Agent 按契约审查，不自动发送或冒称完整审核。重查需提供上份报告及规则 ID，先确认原规则与已用证据版本未变，缺基准或变化须重审；不自动继承或新建报告数据库。交接附件在扩展存储而非项目审核状态目录。

`BY-final` 实际隔离 MCP stdio 检查多章节虚构项目的定位及有状态／无状态字节不变，exit 0；未建立状态时未创建状态。Python 定向检查嵌入式状态与禁用开关 exit 0；实际产品审核页和要求编辑器离屏渲染验证按钮、来源、覆盖原文与未保存交接，宿主后端为测试适配器，不称真实 Stable 链。受影响 Node 317 项及最终四项定向 exit 0；证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BY-final`。未自动读取真实论文、执行语义审核或核 PDF；未验证交接后特定 Agent 实际生成报告或重查，实际履行依赖用户发送并提供材料。

### BX 0.9.118 正式交付

BX 与 BX-R1 通过集中复审，唯一版本源码 `8d6330f98993092831683ca6b1eea2de4bdb8a7e`。目标标签、Release 和输出原不存在；资格、七项发行工具检查及专属 FakeHost、虚构根、非默认管道下真实隔离 MCP stdio 初始化、列工具和读取上下文均 exit 0，唯一正式构建 exit 0。源码包与提交成员逐字节一致，运行资源入包，三个历史未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BX118-*`。

附注标签 `v0.9.118` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.118) 三附件 API 摘要与本地一致：VSIX `abb1e4979775ae6ac9f841d4a4e5f3ab1fbc5c50e94bf411ee36bb247668a1ac`，源码包 `2c9d8c93cf66e1850a8c10a94c430835c34c097707ff293924ef393bfcda0810`，SHA256SUMS `3bba2a93fca7bbc0f92aa143ea9943c78956dfa5e4217fd7e29c5e8c05da3b76`。Stable CLI 无 force 安装同一 VSIX exit 0，CLI、manifest 和 extensions.json 核对为 0.9.118、source=vsix、pinned；stderr 有 Node DEP0169 警告。用户现场 ru 未读取，原因未知；未重载活动宿主或 MCP，加载状态未知，未做包后冒烟。

### BX-R1 已接收依赖的相关范围（已发行安装）

`BX-r1-red2` 经真实普通接收入口先登记回复，已接收依赖所在正文无待审项；队列等待期间只在该文件的固定块外追加虚构注释。依赖块和锚点仍有效，但 BX 初版比较完整原始文件，误报关联依赖变化且未写入。现在对后端已验证的已接收依赖比较登记身份与锚点有效性，不把无关文件内容算成依赖内容；已解析摘录比较文件、块 ID 与实际摘录文本，不把全文修订号算成摘录变化。未能解析的摘录保留原完整投影保护，写入前仍对相关文件使用完整原始内容做并发校验。

真实隔离 JS+Python `BX-r1-green1` 验证同文件无关变化可接收，`BX-r1-projection1` 保留原投影消失路径，`BX-r1-dep1` 验证依赖正文变化拒绝；`BX-r1-excerpt2` 验证带实际 `TSExcerpt` 的稳定摘录允许无关变化，`BX-r1-excerptdep2` 与 `BX-r1-excerptchange1` 验证依赖及独立摘录真实变化分别拒绝，均 exit 0。`BX-r1-node-final` 314 项 exit 0，含显式批原子和未知结果保护；日志在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BX-r1-*`。`BXR1-red1` 的夹具名称不符合脚本约束、摘录首次夹具 `BX-r1-excerpt1/excerptdep1` 的 CRLF 匹配错误，均失败并保留。用户实际 ru 未读取，现场原因仍未知。

### BX 排队接收依赖投影误报（已发行安装）

隔离虚构项目 `BX-red9` 经真实普通排队接收入口登记回复项，其依赖为已接收正文；排队后通过真实 Python 拒绝该正文文件最后一个无关待审项。前后 `acceptance_dependencies` 均为 true，正文未变，而 `cards.sources` 从有该文件变为无，旧版报“审核项、相关内容或依赖已变化”，目标状态和正文未写入。BX 初版对递归依赖使用后端一致原始投影；上面的 BX-R1 进一步限定已验证依赖的相关范围。所选项和旧接口回退保持原有投影，锁内状态与相关文件校验不变。可区分时按项提示版本、定位、依赖或内容变化；显式批仍整体拒绝。

`BX-green2` 以相同真实 JS+Python 路径在无关项拒绝后一次接收回复、核正文和选项，exit 0；`BX-dep2` 实际修改依赖正文后给出依赖失效提示且不写目标，exit 0。`BX-node-final` 311 项 exit 0，覆盖候选、依赖、摘录、依据及未知结果；其后增加显式批真实等待期间一项变更的宿主定向检查 exit 0，整体未写。红例 `BX-red1/2` 准备时分别缺版本和原夹具锚点失配；`BX-red5` 私有管道夹具配置不匹配；`BX-red6` 的依赖实际失效，不能当误报；`BX-red7/8` 缺少 apply 导致拒绝预览未落盘，均保留，不计通过。用户现场 ru 未读取，不能断言其与该隔离复现同因。

### BW 0.9.117 正式交付

BW 通过集中复审，唯一版本源码 `b43410e196cadafe5c795a9305a1dc253756033d`。目标标签、Release 和输出原不存在；资格、七项发行工具检查及专属 FakeHost、虚构根、非默认管道下真实隔离 MCP stdio 初始化、列工具和读取上下文均 exit 0，唯一正式构建 exit 0。源码包成员与该提交逐字节一致，必要运行资源入包，三个历史未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BW117-*`。

附注标签 `v0.9.117` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.117) 三附件 API 摘要与本地一致：VSIX `57015646d07adf91c8ec64084bd5de4b899cbc77d8643ebf58c4e97effdb2ef8`，源码包 `82f0023a0f81d4fca750acbe2a9cd38f1420315469f523b4c6e50f0b3b2cde7e`，SHA256SUMS `e62c551232a07af4dc98eeed73060bdcf433041d972a2817637b5759f9e858ae`。Stable CLI 无 force 安装同一 VSIX exit 0，CLI、manifest 和 extensions.json 核对为 0.9.117、source=vsix、pinned；stderr 有 Node DEP0169 警告。现场小空白窗、Workshop 首次渲染和实窗尺寸未实测；未重载活动宿主或 MCP，加载状态未知，未做包后冒烟。

### BW 首次打开 PDF 浮窗（已发行安装）

本机 VS Code 1.149.0 的移窗命令等待新窗口创建后调用 `moveEditors`，但未等待该转移返回；插件原先紧接着按旧全局标签查找锚点。`BW-red-fixtures` 以受控标签组延迟事件，经真实 `openPDFGroup` 入口重现其余三页在首个标签移入新组前即被打开，exit 1；这证明竞争可达，不证明用户现场空白窗的唯一原因。现在订阅标签及标签组事件，观察首个 PDF 确实进入不同组后才将其作为后续页锚点；等待可由用户取消，不使用固定睡眠或自动关闭标签。

`BW-node-final3` 覆盖实际打开全部入口的冷启动延迟、新组可寻址后再打开、同组打开、并发去重、既有标签补缺及定位、取消等待，322 项 exit 0；末次增加等待结束后的标签存活核对，四项受影响定向检查 exit 0。`BW-node-final` 首次 321/322，冷启动夹具仅等事件循环而未等待实际命令到达，修正为确定性门闩后通过；日志及实际码保存在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BW-node-*`。未启动用户窗口或隔离 Stable 实窗，首次窗口尺寸及 Workshop 实际显示仍未验证，故不宣称现场已复现或完整解决。

### BV 0.9.116 正式交付

BV 与 PDF 意图返修通过集中复审，唯一版本源码 `39d5ad0ade4b6f82e476f3ab5dad8dd43a2f6ec5`。目标标签、Release 和输出原不存在；资格、七项发行工具检查、专属 FakeHost 与非默认管道下真实隔离 MCP stdio 初始化、列工具和读取上下文均 exit 0，唯一正式构建 exit 0。源码包与该提交的成员字节一致，必要运行资源入包，三个历史未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BV116-*`。

附注标签 `v0.9.116` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.116) 三附件 API 摘要与本地一致：VSIX `cfeee10c939b7a4718b993ff1641a090815a9682996dcadc701dd8a685e5b926`，源码包 `1fdb645bbdf3d6b31045abb9ae3be6977743a4814b2863385bebd1bc4691d025`，SHA256SUMS `cf79a36d5c83a3f8cefacc1d3be218be7f6614ca7741f0445548d9fdfb1fbffc`。Stable CLI 无 force 安装同一 VSIX exit 0，CLI、manifest 和 extensions.json 核对为 0.9.116、source=vsix、pinned；stderr 有 Node DEP0169 警告。未操作真实项目的 11 项，不能断言现场同因或已保存；未重载活动宿主或 MCP，加载状态未知，未做包后冒烟。

### BV PDF 发布意图返修（已发行安装）

`BVR1-red2` 通过实际审核页消息入口，在自动审核 PDF 等待时请求正式版，复现旧意图被错误撤销，Node exit 1。现在只有实际构建的同文档审核版会替代其自动请求；正式版、关闭跟随预览和无需构建的打开操作不撤销。每个文档复用一个固定自动请求槽，代际 token 及串行登记防止旧任务覆盖或撤销新版；已有历史请求文件未删除。等待时只核对请求许可，取得审核锁后再一次核状态和源码。

`BVR1-node-final2` 308 项 exit 0，覆盖真实宿主消息、关闭跟随、正式版、两代复用、旧任务迟到、请求槽模拟缺失或替换后的接收和拒绝，以及跨项目队列；`BVR1-unit` 真实 TeX 定向 exit 0，`BVR1-stale`、`BVR1-source` 在独立进程持锁时分别改变请求和源码，旧三产物保持且新构建正常，均 exit 0。早期 `BVR1-green` 测试读取请求槽时撞上写入瞬间、`BVR1-node-fixtures` 的一次 305/306 和 `BVR1-follow` 至 `follow3` 因测试消息未带页面实例失败；真实输出保留，最终检查通过。未做用户 Stable 全链或包后冒烟。

### BV MCP 写锁前等待（已发行安装）

`BV-mcp-red1` 使用真实隔离 MCP stdio 和独立进程持有 writer.lock，复现 `rework_options` 返回通用 `operation_failed`，源码和状态未变化。现在仅在尚未进入写入且确认 `WriterBusy` 时，以 250 ms 间隔最多等待十秒；取得锁后重新读取并执行原有版本及状态校验，不重放已经开始或结果未知的写入。持续占锁返回 `writer_busy_before_start`、明确未写入和需重新读取，自动重试为 false。等待范围参考 [Git 锁实现](https://github.com/git/git/blob/master/lockfile.c#L1223-L1305) 和 [restic 设计](https://github.com/restic/restic/blob/master/doc/design.rst#locks)，十秒对应已有 Windows 阻塞文件锁等待边界。

`BV-mcp-release5` 验证实际锁释放后只保存一次；`BV-mcp-stale5` 验证等待期间状态变化后拒绝覆盖；`BV-mcp-timeout5` 验证持续锁定时返回可辨识的未写入状态；三者真实 MCP stdio 与检查均 exit 0。`BV-mcp-unit`、`BV-mcp-batch-unit` 验证定向锁等待和批操作前项已保存时不重放，均 exit 0。早期 release 至 release3 因虚构夹具角色未确认而失败，release4 保存成功但测试错误假定保留全部历史版本，证据保留。用户现场持锁方未知；未调用用户 MCP 或改动真实项目。

### BV 关联回复的整组范围（已发行安装）

`BV-group-red2` 经真实隔离 MCP stdio 预览并登记明确的回复整组固定块，再用 `submit_options` 提交该完整多段候选；由于未关联具体问题，旧实现按普通单段校验拒绝，正文和状态未变化。现在明确登记的整组对回复也沿用整组校验并保留 scope，返修仍保留原 ID 和锚点；普通 paragraph 不自动升级为 group。`BV-group-green4` 验证同一路径成功、普通多段 paragraph 仍拒绝，以及单项/批量批注可保存、源文件与其他审核项不变、错误选区拒绝；`BV-group-unit` 验证整组返修和批注，均 exit 0。`BV-group-red` 首次因虚构夹具未确认角色而失败，已保留。

用户实际失败调用只知 `prepare_block` 为 paragraph、随后 `submit_options` 有 manuscript/response 操作，失败返回体不可见；上述是已实证的同类缺口，不能断言是实际 11 处失败的确切原因，也未在真实项目保存任何批注或候选。需要进一步归因时，最小缺口是失败调用的完整通用错误文案和对应操作的非正文参数。

### BV 接收后审核 PDF 发布锁冲突（已发行安装）

`BV-red2` 使用真实隔离 latexdiff/latexmk，另一个进程在发布前持有审核 writer.lock，真实复现“PDF 替换失败；另一个审核写入或缓存清理正在进行”，exit 1；不代表已定位用户现场持锁方。自动更新现在只对发布入口尚未取得审核锁的 `WriterBusy` 使用 250 ms 退避，最多等待十秒（对应 Windows 标准阻塞文件锁的有界等待），不在编译或退避时持审核锁，也不重跑编译或接收。发布前在锁内再次核对精确请求、状态和源码；新一代意图、项目/批次切换或关闭自动更新使旧请求失效。各项目 PDF 队列独立，同项目继续串行；真实发布错误保留原提示和产物保护。初版曾为每代创建独立请求文件，后由上述返修改为固定请求槽；历史文件未删除。

`BV-green1` 真实独立持锁后释放，原次编译成功发布；`BV-stale1` 锁争用期间改变请求，旧 PDF、SyncTeX 和导航逐字节不变；`BV-source1` 锁内修改隔离源码后旧产物不发布，后续新构建成功；`BV-unit2` 校验一次编译、短争锁放行、旧意图放弃及真实 PDF 目标写入错误恢复旧三产物，均 exit 0。`BV-node-final5` 302 项 exit 0，含项目关闭取消和跨项目调度。此前 `BV-node-final4` 一项不同方案测试等待断言失败，`BV-node-retry` 单项重跑 exit 0；实际输出及此前定向失败保留在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BV-*`。

`BV-red1` 因误用 unittest.main 纳入原有 NativeReview 全类，95 项运行、84 项 setUp 失败；其中原有性能用例在 setUp 失败，其性能主体未运行。该误操作已向总控报告，后续只选定向测试。未触真实项目、默认管道或用户窗口，未运行清理、删除或发行；脱敏夹具不能证明用户现场持锁方。

### BU 0.9.115 正式交付

BU 通过集中复审，唯一版本源码 `dde84576808bb0cc987746a6dbce08d26afba0ce`。预核远端 master、上一发行及安装、目标 tag、Release 和输出；目标 Release 原为 404。资格检查、七项发行工具检查和专属 FakeHost、虚构根、非默认管道的真实 MCP stdio 初始化、工具列表、读取上下文均 exit 0；唯一正式构建 exit 0。源码包成员与版本提交字节一致，运行资源入包，三个历史未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BU115-*`。

附注标签 `v0.9.115` 指向唯一版本源码并记录双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.115) 三附件 API 摘要与本地一致：VSIX `f2634576cfec4283f6d05f0f5909320c6e4c80878ddbf7c9c82b1b2026645eed`，源码包 `9997ff418ee3b7fe3c9c22f3ced7997106bb71ef7dc3c9772da2b41764986996`，SHA256SUMS `68470de10eca8118cbb292119c78b7781540a76652dfa661168a9971f5950bb1`。Stable CLI 无 force 安装同一 VSIX exit 0；CLI、manifest 和 extensions.json 核对 0.9.115、source=vsix、pinned；stderr 有 Node DEP0169 警告。未做包后冒烟或真实项目接收，未重载活动宿主及 MCP，加载状态未知。

### BU 接收时相关文件误报

经用户明确授权，只读检查 ol、om 的必要候选元数据及其引用范围；两项分别关联不同的已接收正文块，正文无待审项。未将真实内容写入仓库、日志或交付物。结构脱敏夹具 `BU-shape-red3` 使用 0.9.114 实际公开接收路径和真实隔离 Python，复现“相关文件已变化”且正文、状态未写入；这证明该结构可触发误报，不能证明用户现场同时不存在其他变化。

后端现在向接收校验提供相关已接收依赖及摘录的统一原始文件投影，并核对依赖块；前端区分缺失可信投影与真实文件变化。决定入口在写锁内复核相关文件版本，随后沿用既有事务校验；相关块变化、脏缓冲与未知结果保护保留。`BU-shape-green2` 两项一次决定成功并逐字核隔离回复、正文未变；`BU-unrelated`、`BU-depchange`、`BU-cas`、`BU-excerpt2`、`BU-legacy` 均 exit 0，分别覆盖无关变化、真实依赖变化、最后校验后的变化、摘录原始投影和旧嵌入状态。`BU-py-fresh2` 定向 Python exit 0；`BU-node` 301 项 exit 0，不含性能测试。`BU-renamed5` 用不同回复名及章节子目录经相同真实接收链两项成功，角色扫描的独立证据为总控提供的 `BU-roles-gi3uob68`，该接收夹具本身不声称验证了角色确认界面。

红例与失败保留于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BU-*`：夹具初始化 `BU-shape-red`、`BU-shape-red2`，构造摘录时错误修改锚点的 `BU-excerpt`，更名夹具 `BU-renamed` 至 `BU-renamed3`，以及未设置隔离根的首次 Node 调用和直接重用既有 Python 夹具的失败，均不计为通过；后续分别以独立夹具完成验证。未在真实项目接收或修改稿件、状态，未操作用户窗口、默认管道，也未发行安装。

### 0.9.114 发行与安装

BT 与 BT-R1 通过集中复审，唯一版本源码 `143b0f6cb2e64ee62e4e00a56aefe45c6c8e24aa`。资格、七项发行工具测试及专属 FakeHost、虚构根与非默认管道下真实 MCP stdio 初始化、列工具、读取上下文均 exit 0；唯一正式构建 exit 0。源码包成员与该提交字节一致，运行资源入包，三个既有未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BT114-delivery-*` 及 `BT114-artifacts.json`。

附注标签 `v0.9.114` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.114) 三附件 API 摘要与本地一致：VSIX `409ad4336406d46509bab2bf69c5cf06ba62d7ed6bd0a3f9b57f51435a5e232e`，源码包 `e85579d2b036766c58d553c69203d061c07465099b4f0612bf95cd78d1341e68`，SHA256SUMS `cecaf9d9dd77ea96af98d2123c16ff725943186db2e9680d9010b61d0996d3ac`。Stable CLI 无 force 安装同一 VSIX exit 0；CLI、manifest 和 extensions.json 核对 0.9.114、source=vsix、pinned，stderr 有 Node DEP0169 警告。未做包后冒烟、编译真实项目或重载，活动宿主与 MCP 加载状态未知。

### BT-R1 导言环境宏误拦截（待集中复审）

集中复审以合法导言宏定义、相邻完整分组及正文候选发现，BT 的相邻分组检查把导言中的环境命令当作活动环境，错误拒绝预览。`BT-review-qgczdx4u` 的虚构稿实际 pdflatex exit 0；`BTR1-red1` 以相同结构在真实 paragraph_span 复现误拒 exit 1。检查现限定在已有正文边界内，并将安全位置换算回全文偏移，不改变导言或扩大宏解析范围。

`BTR1-units` 25 项 exit 0，含该导言回归；`BTR1-shape` 同一 pk、pl 脱敏结构真实 latexdiff/latexmk exit 0；`BTR1-final` 包含相邻损坏分组拒绝并保留 PDF、SyncTeX 与导航，`BTR1-bslegacy`、`BTR1-bsside`、`BTR1-br` 既有受影响真实 TeX 回归均 exit 0。完整日志在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BTR1-*`，红例保留。未接触用户稿件、审核状态或窗口，未发行、安装、删除、性能测试或重载。

### BT 回复 PDF 相邻分组（待集中复审）

经作者授权只读核对 pk、pl 的固定块与最新版本：两项待审，固定块中的选区与对应原文匹配，候选分组各自平衡；前一完整分组跨空行，比较上下文错误地从组内开始。未运行真实项目或修改论文及审核状态，不把局部原文、候选或状态复制进仓库和日志。结构等价脱敏夹具保留两项范围长度、相对位置、换行、命令及候选差异，以独立虚构根和 FakeHost、专用非默认 pipe 运行。`BT-shape-red` 使用 0.9.113 的实际段落范围逻辑和真实预览入口，报同一 pk、pl 分组错误，exit 1；`BT-red2` 在另一个纯虚构侧车夹具以未修改的 0.9.113 入口重现相同错误。

当比较上下文的边缘落在完整且不含当前编辑的相邻独立行分组内，修复仅收回未修改的上下文，原分组及编辑范围保留；相邻分组无法验证完整时拒绝并保留旧产物。`BT-shape-green2` 对同一脱敏结构用真实 latexdiff/latexmk 生成 PDF，核两项新旧差异、独立导航及原分组，exit 0；`BT-final2` 对虚构夹具验证损坏分组拒绝并保留 PDF、SyncTeX 和导航，exit 0。`BT-units2` 24 项，`BT-bslegacy2`、`BT-bsside2`、`BT-br2` 受影响既有真实 TeX 回归均 exit 0。`BT-red1` 初次夹具未满足固定块约束、`BT-final1` 显示原有损坏组可能被编译器接受，均 exit 1 并保留；后者促成边界完整性检查。证据位于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BT-*`。结构等价脱敏验证不能替代对用户真实稿的编译；未触真实稿写入、用户窗口或默认管道，未发行、安装、删除、性能测试或重载。

### 0.9.113 发行与安装

BS 通过集中复审，唯一版本源码 `686f831ba3d65ece7807e15bce26ca9abe610824`。资格、七项发行工具测试与专属 FakeHost、虚构根及非默认管道下真实 MCP stdio 初始化、列工具、读取上下文均 exit 0；唯一正式构建 exit 0。源码包成员与该提交字节一致，运行资源入包，三个既有未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BS113-delivery-*` 及 `BS113-artifacts.json`。

附注标签 `v0.9.113` 指向该源码并含双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.113) 三附件 API 摘要与本地一致：VSIX `6a45c0d7212ad7bea8155a9124e6b56beac8647434bf5d40dbf6fa8fa5248d6b`，源码包 `c50c73e6d8b635734018c668cf7001f496fa2458d1acdfe88e7b44ddaf739de2`，SHA256SUMS `7439229d930815dc2880c2996135e3a56cf9982f44ad0e2b5942938c2f9c48fe`。Stable CLI 无 force 安装同一 VSIX exit 0；CLI、manifest 和 extensions.json 核对 0.9.113、source=vsix、pinned，stderr 有 Node DEP0169 警告。未做包后冒烟或重载，活动宿主及 MCP 加载状态未知；真实用户 pk、pl 及其他分组形式未验证。

### BS 审核 PDF 分组边界（待集中复审）

用户报告 `pk,pl` 的比较范围从未闭合分组内部开始；未读取现场稿，无法确定现场候选或 AI 的具体问题。`BS-pdf-red6` 在支持的旧嵌入状态和真实 preview 中复现同一文案：虚构原稿与替换后的完整稿均先经 pdflatex exit 0，两个候选处在跨段的独立颜色组内。`BS-pdf-sidecar-red` 在正常 sidecar 固定块入口复现相邻完整颜色组的未修改边缘被误纳入上下文，exit 1；采用冻结基线的原 paragraph_span。两种都是已证实的插件比较范围缺口，不据此推断用户现场原因。

仅对可证实为独立正文、结构完整且不包含数学或不透明环境的字面颜色声明组，保留原有组和声明，修正组内段落或邻接组的上下文边界，不扩大候选编辑范围。命令参数、数学、未知及未闭合结构不套用该处理。`BS-pdf-final4` 真实 pdflatex、latexdiff、latexmk 验证两候选独立导航与颜色、邻文，损坏原组和非法候选均失败并保留已有 PDF、SyncTeX、导航，exit 0；`BS-pdf-final2` 真实 sidecar 邻组、`BS-pdf-final3` 原 BR 相邻回复与未闭合环境、`BS-pdf-units2` 23 项均 exit 0。业务导入前已核 FakeHost、精确虚构根和独立非默认 pipe；日志 `D:/latex-writing-checks/review-pdf-insertion-20261201/BS-pdf-*`。

失败保留：red1 测试根环境变量缺失，red2/3 组内位置不满足固定块安全边界，red4/5 固定块组约束拒绝局部候选；green1 仅为早期不具备完整安全边界的实验，未采用。真实用户模板、宏参数和用户现场未验证；未发行、安装、删除、性能测试或重载。

### 0.9.112 发行与安装

BQ-R3/R4、BR 与聚焦返修集中复审通过。唯一版本源码 `2fe2b8ab02633c9eb832477248e5dc7a46197a8f`，资格、七项发行工具测试及专属 FakeHost、虚构根和非默认管道上的真实 MCP stdio 初始化、列工具和读取上下文均 exit 0；唯一正式构建 exit 0。源码包成员与该提交字节一致，运行资源入包，三个既有未跟踪目录未入包。证据 `D:/latex-writing-checks/review-pdf-insertion-20261201/BR112-delivery-*` 及 `BR112-artifacts.json`。

附注标签 `v0.9.112` 指向该源码并记录双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.112) 的三个附件 API 摘要与本地相同：VSIX `6ef034afc3dc866b16c494391d2162159969bdf99791154295c0cf53a9486661`，源码包 `1d4d1c8431e7e34ce48e431346d4e8c7d1896097ea10606577b841ef915f3b2a`，SHA256SUMS `645129f4b7a7c491c5ea6ecda9a090d3cb9b57b63dceb13533d9501393c056ae`。Stable CLI 无 force 安装同一 VSIX exit 0，CLI、manifest 和 extensions.json 核对 0.9.112、source=vsix、pinned；stderr 有 Node DEP0169 警告。未做包后冒烟或重载，活动宿主及 MCP 加载状态未知；用户现场触发条件、真实 Stable 全链及本次 PDF 实窗聚焦未验证。

### BR 已有 PDF 窗口聚焦返修（待集中复审）

打开全部 PDF 先补缺失标签，再至多激活当前审核所属的已有 PDF；目标已激活则不发命令，目标关闭或无法确认标签组时明确报错，不新建副本。`BR-focus-red1` 复现四页已有时漏掉聚焦，exit 1；`BR-focus-node1` 受影响 Node 测试 309 项 exit 0，覆盖四页已有、部分补页、并发、定位和目标消失；另以不同活动标签组验证已有 PDF 的激活，2 项 exit 0。日志在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BR-focus-*`。以上为产品命令路径与受控标签模型；本次返修未在真实 Stable 窗口实测，其他独立宿主的标签不在当前宿主可见范围。

### BQ-R4 末次核对与列表当前项（待集中复审）

`BQR4-red2` 普通排队和 `BQR4-red4` 显式多选在首份真实 cards 返回后修改另一个审核项的无关元数据，均在真实公开 JS/Python 路径复现“待接收期间审核状态或正文已变化”，exit 1；用户现场具体写入者和活动版本未知。最后核对遇到状态或相关文件变化时，重新读取权威卡片，比较已冻结的精确项、版本、选项、块内位置、相关依赖和证据，并核对磁盘与编辑区，再以新 state SHA 提交；等待可证明未进入写入的 writer lock 后也执行相同核对。持锁前无法证实的变化仍拒绝，不对未知结果重放。普通请求中可确证已变的项单独提示和恢复，其余独立项仅在确认未写时继续；显式批仍为原子组。

`BQR4-green1/2` 使用真实 Python 与独立虚构项目验证普通 A/B/C 与显式多选在无关状态变化后各一次成功写入；`BQR4-source1` 同文件无关正文变化后验证原组选项、状态及全文；`BQR4-lock1` 真实另一进程持 writer.lock，首次真实决定返回可证明未进入写入的冲突，释放锁并修改无关元数据后重新核对、最终仅一次实际成功事务，均 exit 0。`BQR4-partial1` 精确变化项 7 未写且提示，其余 8/c 只写一次；`BQR4-atomicguard1/2` 实际修改所选项元数据或正文，显式批全部不写，均 exit 0。嵌入式 state 与摘录采用相同正文投影的宿主测试通过；不将其称为独立真实 Python 端到端覆盖。业务 Python 在导入或连接前核 FakeHost、确切虚构根及专属非默认 pipe。

主页面切项时底部当前项高亮和滚动跟随，保留已勾选项及 Ctrl/Shift 锚点；待接收隐藏项不再留下旧高亮。`BQR4-highlight-red1` 复现勾选时不跟随，exit 1；`BQR4-highlight-ui4` 使用产品真实列表和审核页的离屏渲染及宿主桥，验证上一项/下一项、目录切换、折叠异文件组展开、滚动、勾选和 Shift 连选，exit 0；已看截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-05f7702c7e0a579738db96fbf345f85c.png`。`BQR4-node6` 受影响 Node 测试 301 项 exit 0。该 UI 不是用户 Stable 全链；未触真实稿、窗口或默认管道。

首败保留：`BQR4-red1` 夹具 endpoint 拼写错误 exit 1；red3 等待的错误通知类型不对，进程 exit 0 但测试未完成，不算通过；`BQR4-guard1` 错把原有 rework 状态断言为 pending exit 1，guard2 修正通过；`BQR4-highlight-ui1` 鼠标悬停覆盖所测背景、exit 1，移开后通过；`BQR4-node1/3` 因旧揭示参数断言及测试轮询过早结束 exit 1，最终 node6 通过。完整 stdout/stderr/真实退出在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BQR4-*`。无性能、删除、发行、安装或重载。


### BR 回复审核 PDF 与打开全部 PDF（待集中复审）

`BR-pdf-red5` 在真实隔离回复文档和实际生成入口复现相邻普通回复与多段回复范围裁剪导致 `doneissue` 未闭合，exit 1；不能推断用户稿件的具体触发项。对已确认的纯文本外层环境，比较范围在遇到独立整段回复截断时移到环境内部，外层仍留在原文档，失败定位收窄到实际处理块的候选。`BR-pdf-adjacent2` 使用真实 latexdiff、latexmk 生成 PDF，核两项内容、相邻环境、源和状态；构造真实未闭合后拒绝且原 PDF、导航和 SyncTeX 字节保持，exit 0。`BR-pdf-units` 22 项、`BR-pdf-slots` 和 `BR-pdf-response` 均 exit 0，覆盖已有空插入与多段回复。真正不具备纯文本容器契约的环境不会被当作可拆分容器。

打开所有 PDF 以实时 tab/group 识别当前项目的四个目标，已存在则跳过，缺失才在现有目标组补开；定位仍可显式激活已有目标。`BR-nav-red1` 旧代码对已存在的三个标签也执行打开，exit 1；`BR-nav-test3` 六项 exit 0，覆盖实际审核页消息入口、身份摘要失效重建、跨组、1–4 个已有标签、并发及定位激活；`BR-node2` 受影响 Node 测试 305 项 exit 0。旧 BI 私有 Stable/Workshop 证据验证过组和标签契约，但本次修复未在真实 Stable UI 复验：既有隔离启动曾出现 Default 前台变化、归因未知，无法事前保证不干扰用户，不再次启动。其他独立 VS Code 宿主的标签不在当前宿主实时 tabGroups 中，不宣称可见。

失败记录保留：`BR-pdf-red1` 最小切片复现同文案；red2–4 分别因测试状态初始化和问题关联夹具未满足契约先失败，red5 到达真实入口并出现原文错误；`BR-pdf-green1` 编译后测试直接匹配被 latexdiff 标记拆分的源码失败，改为提取 PDF 文本后通过；`BR-nav-test1` 旧断言期待打开已有标签，更新为检验项目切换时不打开后续标签。所有日志在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BR-*`。未触真实论文、用户窗口、默认 pipe；未删除、性能测试、构建发行包、安装或重载。


### BQ-R3 连续接收与待审列表（待集中复审）

用户反馈 0.9.111 连续接收出现“待接收的项或正文已变化”。`BQR3-red1` 在隔离真实 Python 及公开 JS 入口重现同类可达路径：另一文件的独立接收改变全局 accepted 后，原来排队的 7 和 c 被错误拒绝，exit 1；用户现场当时的实际状态和触发原因未知。比较现在使用同一权威候选字段，保留精确版本、方案、块内选区、块内容、相关依赖、证据和摘录；可证实固定块不变时允许文件其他部分变化及绝对坐标移动，提交前仍以最新状态和相关文件做事务校验。无关单击组中确证失效或后端事务前报告重叠的项逐项提示，独立项可继续；用户显式多选仍为原子组。未知结果不自动重放。

`BQR3-real5/6/7/8` 均 exit 0：真实公开命令及审核页消息入口驱动隔离 Python，同窗数字正文与字母回复、同文件错开及跨文件 A/B/C，另一项先接收引起的状态和位置变化，以及跨窗口先后写入，均核版本、方案、状态和最终全文。`BQR3-partial1` 实际预检排除失配项后只提交独立项，exit 0。`BQR3-overlap3` 真实后端对 7/10 重叠返回 exit 2，重试前源码与状态字节未变，随后仅独立 c 写入 exit 0；`BQR3-atomic4` 对相同冲突的显式多选整批保持待审且文件不变，exit 0。业务 Python 在导入前核 FakeHost、确切虚构根及专属非默认 pipe。

登记后待审列表和目录立即隐藏该项及别名并清除其勾选，其他选择保留；刷新不复现，撤销或确认未写恢复，未知结果保持隐藏待核对。`BQR3-regression7` 受影响 Node 测试 297 项 exit 0；`BQR3-headless2` 使用真实产品列表和审核页渲染、测试宿主消息桥验证隐藏、刷新、撤销、保留其他勾选及显式批量隐藏，exit 0；截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-90ca72bc197204000532100afb62a604.png` 已查看。离屏渲染不是用户 Stable 完整链，未验证用户实际论文或公式。

首败及夹具失败保留：`BQR3-overlap1` 未更新测试编号计数 exit 1；`BQR3-conflict1/2` 被前置失配过滤而未到预计重叠门闩；`BQR3-atomic1` 测试桥模块路径错误、`BQR3-atomic2` 轮询等待子进程过早失败，均 exit 1；`BQR3-headless1` 夹具源码截取错误 exit 1；`BQR3-regression1/2/3/5` exit 1，分别包含旧列表断言及异步等待问题，已按真实状态更新断言或改等实际事件，最终 `regression7` 通过。完整输出在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BQR3-*`。未触真实稿、用户窗口、默认 pipe，未做性能、删除、构建、发行或安装。


### BQ 正式交付

BQ、BQ-R1 与 BQ-R2 通过集中复审；版本源码 `4eb6be7e934835d6af373d4f5ab4dcefcb288ba0`。发行资格、隔离 FakeHost/专属 pipe 的真实 MCP stdio 初始化、工具列表及上下文、七项发行工具测试均 exit 0；唯一一次 `scripts/build.py` 正式构建 exit 0。运行及源码包资源与版本源码逐项核对通过，三个原有未跟踪根目录未入包。

附注标签 `v0.9.111` 对象 `2c0a4c3da72b3e5e381227f4f3b9d11bdb28c21e` 指向上述源码并记录双包摘要。[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.111) 非草稿、非预发行，三附件 API 摘要与本地一致：VSIX `bfd1cebbf31250a515dbfb74c3e43cd7086b4549313faaca033f05223ae86e2c`，源码包 `1906a427357b3003eb5e3a619a963e5825713011613d453151b0fd2bdc111498`，SHA256SUMS `42bc366f30194729c77134611d1170e5865edcd4e772253623081845d7ac806b`。同一 VSIX 经 Stable CLI 无 force 安装 exit 0；CLI、manifest 和登记为 0.9.111、source=vsix、pinned，安装 stderr 有 Node DEP0169 警告。证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BQ-delivery-*`。

复用下列功能证据；未实测用户 Stable 全链与 KaTeX，未触真实稿或用户窗口，未重载/重启活动宿主及 MCP、未做包后冒烟或删除。安装登记不证明活动宿主已加载新版。首次发行脚本准备时因指定的工作目录尚未创建，进程启动被拒，未执行任何脚本；创建目录后检查通过。

### BQ-R2 真实卡片与相邻块（集中复审通过）

排队快照比较后端权威候选字段，忽略复用差异计算时缺省的展示派生字段，并从完整源码核对位置；自身已确认事务后，仅在块身份、相对选区、块内容、候选、依赖及证据保持时允许绝对坐标和整文件版本改变。无关状态变化后也以精确快照而非旧全局摘要确认后续项。

`BQR2-red2` 用原源码、公开 JS 接收命令、隔离真实 Python 卡片入口复现首项错误拒绝，exit 1；`BQR2-coordred` 在仅规范化卡片字段但保留旧绝对坐标比较的隔离变体中，首项实际写入后第二项错误拒绝，exit 1。`BQR2-real2` 暴露无关元数据变化后仍用旧摘要阻断第二项，exit 1，修复后 `BQR2-real5` exit 0：同一虚构源码文件中第一项 A 在第二项 B 前入队，宿主已持写入互斥、第一批 Python 调用前门闩暂停时登记第二窗口，先后两次实际 `decide-batch` 均 exit 0；精确断言版本、方案、两项状态、首批后第二块位置变化与内容不变、最终全文逐字相等，并在首批前修改无关项元数据。入口使用独立 FakeHost、确切虚构根和非默认私有 pipe；后台备份以隔离宿主桩替代，无实网。

`BQR2-regression2` 受影响 Node 测试 292 项 exit 0；随后补充事实证据比较，`BQR2-node3` 八项 exit 0，最终真实后端 `BQR2-real5` 通过。`BQR2-regression1` 同步测试等待夹具过早结束 exit 1，改为等待实际写入事件后通过；`BQR2-red` 首次脚本事件等待未完成但进程退出，未作为红例，均保留。未重跑用户 Stable 或 UI，沿用 BQ-R1 隔离界面证据；未触真实论文、默认管道、删除、性能、构建或发行。

### BQ-R1 连续接收返修（集中复审通过）

排队时冻结所选项、关联依赖及相关正文和摘录；无关状态变化可采用新状态摘要继续，相关变化及提交前文件变化仍拒绝。提交结果未知按项目、状态文件和批次隔离；审核页“核对刚才这批”仅在事务不再运行且每项准确结果明确时解除该范围阻断，不自动重送。普通入队以审核页及状态栏显示数量、截止和写入状态，可撤销尚未写入项，不弹常规进度通知。

`BQR1-red` 在旧源码的实际宿主入口复现无关状态变化导致不接收，exit 1；`BQR1-regression4` 288 项 exit 0，含无关变化、候选/依赖/摘录变化、预检后文件变化、结果未知后精确核对、证据不足及项目隔离；随后补充核对期间关闭项目的保护，`BQR1-node8` 受影响五项 exit 0。`BQR1-regression1` 旧夹具源码与新基准不一致导致门闩无法到达，执行者终止该自有测试进程，实际 exit 4294967295；`BQR1-regression2` 三项失败、`BQR1-node4/5` 失败均保留，修正夹具与等待后重测。`BQR1-headless4` 产品实际审核页及测试宿主桥完成状态显示、撤销、继续浏览与写入期间入队，exit 0；截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-7dd23a6f65951e082e91048897cd4bab.png` 已查看。`BQR1-headless1/2` 各 exit 1，分别为撤销后未先导航回原项和页面动作尚未启用；夹具拒绝 KaTeX 资源 URI，不能据此验证公式或 Stable 完整链。未触用户稿件/窗口/默认管道，未删除、性能测试、构建或发行。

补充提交前及锁等待重核中相关文件的未保存编辑保护；`BQR1-node9` 相关文件变化、脏摘录与三类锁等待入口共八项 exit 0。

### BQ 连续接收合并（集中复审通过）

单项明确选择按项目和批次登记，一分钟从首项起算且不随继续点击延长；到期调用既有批量事务。写入期间新意图进入下一窗口，明确的批量保持独立并可等待前一事务；待写可撤销，实际写入保持互斥及草稿、版本、正文、暂缓和未知结果保护。已确认的前一事务可更新后续队列的状态基准；项目或批次变化、外部变更及冲突不自动覆盖或重放。

`BQ-red` 旧路径复现忙碌，exit 1。`BQ-regression7` 最终受影响 Node 测试 279 项 exit 0，含可控时钟、队列、撤销后重新登记、同步、冲突和既有入口；先前 `BQ-regression`、`BQ-regression2` 至 `BQ-regression5` 失败及实际输出保留。`BQ-python2` 隔离真实 CLI 单项后跨文件批量成功，`BQ-python3` 同文件 9 后批量 7、8 成功，均 exit 0；后者脚本末尾沿用了“不同文件”的错误文字，以实际卡片文件和状态为准。首次 `BQ-python3` 从命令字符串运行因无 `__file__` exit 1，改用脚本运行；`BQ-python` 的冲突首败 exit 1 保留。所有业务调用使用虚构项目和私有隔离。

`BQ-headless8` 真实产品审核页及测试宿主消息桥，在第一批写入门闩未释放时继续点击，并核后续独立批量和下一窗口的真实宿主调用顺序，exit 0；截图已查看。测试浏览器拒绝夹具中的 KaTeX 资源 URI，不能验证公式或真实 Stable 宿主全链；`BQ-headless`、`BQ-headless3` 至 `BQ-headless5` 的失败及日志保留。未触用户论文、窗口或默认管道，未执行性能测试、删除、构建或发行。

### BP 备份快照与连续接收（集中复审通过，已发行安装）

BP 与 BPR1 集中复审通过。0.9.110 唯一构建源码 `268e5dd57458ace76a7f1a0e9a8f4f0a45b8126f`；发行资格、隔离 MCP 初始化／工具列表／上下文及七项发行工具测试均 exit 0，`scripts/build.py` 正式运行一次 exit 0。附注标签 `v0.9.110` 对象 `f0ea5dcb062a17b8cef35bde84a125b21087eb3f` 指向该源码并记录双包摘要。[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.110) 非草稿、非预发行，三附件 API 摘要与本地一致：VSIX `7e2e2407362587866596e9ca2e02b46155e9e2410c61ecb31ab7415c91784488`，源码包 `028e0050d0284cce468cb81a4ae3a6ec148f41aad3f5b2adb2884d59d05acdeb`，SHA256SUMS `a9b32440a83233da038ae1722719e82a21a8ff3e7a99ec860a76473169c329b7`。同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest 和登记核为 0.9.110、source=vsix、pinned；安装出现 Node DEP0169 警告。证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BP-delivery-*`。未重载或重启活动宿主和 MCP，加载状态未知；未做包后冒烟，三个未跟踪根目录保留且未入包。

集中复审返修：持续写锁等待改为可取消的进度通知；取消在再次发出决定前生效并释放操作锁，已发出的写入按实际结果结算。手动精简在双锁下先读取并校验待合并账本，再落盘审核状态；损坏账本不覆盖。`BPR1-manual` 使用真实隔离 checkpoint 和本地虚构 Git 远端，核损坏账本拒绝后正文、状态与 pending_backup 不变，有效账本保留新增字段，exit 0；未运行清理。`BPR1-node` 三种入口的等待取消与短等待恢复 6 项 exit 0；额外覆盖写入发出后取消仍按实际成功结算。最终 `BPR1-regression` 263 项 exit 0，未运行性能用例；真实用户 Stable 全链未测。

上述两次 Node 测试的完整原始工具输出和真实退出码保存在执行聊天 `local/01a2429e-e6b1-7321-baf5-ccc03c1aaf74` 的对应工具记录；`BPR1-node/fixtures` 与 `BPR1-regression/fixtures` 是夹具目录，未生成独立 stdout 文件。总控已从该聊天核对实际退出码，未为补文件重复运行。

后台备份账本使用独立锁，审核凭据取样仍短暂持审核写锁；账本与精简路径按审核锁、账本锁的次序保护。普通已跟踪文件也使用冻结字节及私有 Git index 生成备份提交，保留用户暂存区和提交钩子；后续接收留待下一次备份。仅对决定入口尚未取得写锁的明确机器码等待并重核原项目、批次、版本、正文、缓冲及草稿，其他错误不自动重放。成功写入后释放本次前台写锁，后续刷新不能释放其他写入的锁。

隔离实测 `BP-split` 中账本持锁时单项及批量接收 exit 0，真正审核写锁冲突 exit 2 且正文与状态不变，释放后接收 exit 0；`BP-freeze4` 用真实产品 Python 和本地虚构 Git 远端核第一份冻结提交与后续接收、第二份备份和凭据边界，exit 0，`mcp-check2` 隔离真实 MCP 回读 exit 0。`BP-plain4` 核普通文件冻结、后续修改、其他暂存项及 pre-commit 钩子，`BP-mixed` 核取样中变更会拒绝提交，`BP-compact` 核自动精简的锁及账本保留，均 exit 0。`BP-regression2` 259 项 Node 测试 exit 0，覆盖三个接收入口、重复写入、状态和正文变化及未知错误；既有性能用例未执行。真实用户现场的持锁方未知，未验证用户 Stable 全链。

过程失败保留：`BP-node-red` 首次接收锁冲突未自动恢复；`BP-freeze` 暴露账本等待时仍持审核锁，已修复；`BP-freeze2` 门闩夹具等待次数错误、`BP-freeze3` 预期未计产品清理标记、`BP-plain` 换行预期错误，分别修正后上述验证通过；首个 MCP 回读断言路径错误，`mcp-check2` 通过。`BP-single-refresh-red` 复现已保存后刷新阻挡下一次接收；green 和 green2 夹具选错文件分组，green3 通过。证据位于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BP-*`。未访问真实论文、用户窗口或默认管道，未执行性能测试、删除、构建或发行。

### BO-R2 批量接收再次报告忙碌（集中复审通过，已发行安装）

BO-R2 及锁归属返修通过集中复审。0.9.109 唯一构建源码 `65e84981fcb44c53bd33f84636de42553bee6fca`；版本资格、隔离 MCP 初始化／工具列表／上下文及七项发行工具测试均 exit 0，`scripts/build.py` 正式运行一次 exit 0。附注标签 `v0.9.109` 对象 `d0b442c5e7dc7702ac576313e68afd29523e3148` 指向该源码，注释记录双包摘要。[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.109) 非草稿、非预发行，三附件 API 摘要与本地一致：VSIX `202382dc1187a6d55cfe6ada83ccef1c2dc90224e4f7e41e136e039f0ba6c0d2`，源码包 `f31ee15c1b3a775ac41ca0700b1a3b0282eacbfc497d687b03410a622bed402e`，SHA256SUMS `c7f4afd239e3bc627e58630f722ad2217e85ec1e9b5b89cfb2b29f64829ea104`。同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest 和登记核为 0.9.109、source=vsix、pinned；安装出现 Node DEP0169 警告。证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BOR2-delivery-*`。未重载或重启活动宿主和 MCP，加载状态未知；未做包后冒烟，三个未跟踪根目录保留且未入包。

复审返修：同步写入释放锁后、只读刷新仍在进行时，另一批真实写入若持锁，后续点击原会错误等待已完成的同步。`BO-r3-red` 在该交错下重现未立即拒绝，exit 1；现在同步释放写锁时停止向新请求发布等待句柄，已取得句柄的请求仍等原同步刷新完成并重新核对。`BO-r3-green` 12 项 exit 0，覆盖即时拒绝、无延迟写入、原同步等待继续、失败与版本保护，以及其他写入的锁归属。未改发行版本。

用户现场先行操作未知，不能断言其原因。隔离宿主经公开入口复现三类可达阻挡：所选项只读准备未完成时，底部勾选及中央目录首次接收均被拒绝、未调用决定写入（`BO-r2-red` exit 1）；正文同步写入进行时两个入口均立即拒绝（`BO-r2-sync-red` exit 1）；前一批已保存但只读刷新未结束时另一批被拒绝（`BO-r2-refresh-red` exit 1）。准备与打开审核页不再占写锁；提交保存后释放本次锁，不释放其他写入的锁。同步期间允许保留一次明确的批量接收意图并提示等待，冻结原项目、批次、项目版本和选项，同步成功后重新核对上下文、草稿、缓冲及版本，只执行一次；同步失败或状态变化则停止，真正并发写入和重复意图仍拒绝。保留草稿定位、陈旧版本和保存后刷新失败提示。

`BO-r2-functional`、`BO-r2-navigation2`、`BO-r2-wait-guards` 与 `BO-r2-refresh-ownership` 分别验证两入口、浏览读取、同步等待、选择冻结、重复操作、版本／批次／脏缓冲变化、同步失败及锁归属，exit 0；最终产品源码对应 `BO-r2-regression` 229 项 exit 0，后续仅补充测试断言并单独通过，既有性能用例未执行。`BO-r2-headless2` 渲染实际审核页并用消息桥核中央范围全选、同步中接收按钮可用及仅发送一次，exit 0、截图已实看；KaTeX 本地 URI 被拒，未验证公式或用户 Stable 全链。`BO-r2-headless` 首轮交互断言通过但宿主消息尚未结束便关闭页面，外层 exit 1；修正等待后以 headless2 为准。`BO-r2-sync-green` 和 green2 曾因新增自检误把中央页自身操作当并发而失败，已修正；`BO-r2-navigation` 夹具等待互相依赖而中断，修正后 navigation2 通过。所有过程保留于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BO-r2-*`；未触真实论文、用户窗口或默认管道，未跑性能或删除。

### BO 批量接收忙碌提示与草稿定位（集中复审通过，已发行安装）

BO 和 BO-R1 集中复审通过。0.9.108 唯一构建源码 `b922f9b36a4d34111bf394a092428e88b567e516`；版本资格、隔离 MCP 初始化／工具列表／上下文及七项发行工具测试均 exit 0，`scripts/build.py` 正式运行一次 exit 0。附注标签 `v0.9.108` 对象 `51de15f80e25c974e39738de32b8caf44de09dea` 指向该源码，注释记录双包摘要。[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.108) 非草稿、非预发行，三附件 API 摘要与本地一致：VSIX `a7c2417569e44951c1b2140930a45ba487a2a530085443b866ef04fb0bf0668a`，源码包 `f7ac5aff39f3295beeebbf9866ce141a89172bb09e6c67053cb5869bfa23889b`，SHA256SUMS `5a2f7e6d53d2bb6fc251a3256bc354177c73e7e2500ab554c112bae1048baa5c`。同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest 和登记核为 0.9.108、source=vsix、pinned；安装出现 Node DEP0169 警告。安装脚本准备时一次因工作目录尚不存在未能创建进程，建立目录后实际安装成功。证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BO-delivery-*`。未重载或重启活动宿主和 MCP，加载状态未知；未做包后冒烟，三个未跟踪根目录保留且未入包。

BO-R1 集中复审返修：同步异步预检期间若批量写入取得锁，原逻辑仍进入同步并可能释放其他写入的锁。`BO-r1-red3` 用公开批量命令和受控预检交错重现同步写入口错误调用，exit 1；修复后 `BO-r1-green` exit 0。同步在取锁点重新核对忙碌状态、项目与批次，保留待处理文件及到期状态；异步读取期间切换作用域不会继续使用旧 PDF 作用域。CRLF／CR 多行批注比较规范化后的显示文字，保存时仍传原始文本做并发校验；恢复草稿使用相同规则。`BO-r1-headless-red` 用旧审核页复现未改多行批注误拦截，exit 1；`BO-r1-headless-green2` 实际渲染产品审核页及宿主消息桥，核未改提示、不拦截、真实修改拦截并定位，以及编辑消息保留原始换行，exit 0，截图已查看。恢复草稿另有定向测试通过。离屏夹具仍有 KaTeX 本地资源被拒，不能证明公式渲染或真实 Stable 全链。

最终 `BO-r1-regression2` 218 项 exit 0，既有性能用例未执行。过程限制：`BO-r1-red` 首次测试等待错误读取次数而中断；`BO-r1-red2` 因测试时序不足错误通过，调整为确定性交错后以 red3 为准。`BO-r1-headless-green` 缺少隔离夹具 package.json，业务测试未启动即 exit 1；补齐后 green2 通过。所有记录保留在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BO-r1-*`。

`BO-red` 在虚构宿主重现：已保存正文的同步写入已结束，但后续卡片只读刷新尚未结束时，首次批量接收被忙碌提示阻挡，`decide-batch` 调用数为 0，测试 exit 1。现将写入锁限制在同步写入阶段，保留刷新串行、状态版本与正文检查；刷新结束不能释放另一正在运行的写入锁。真实并发写入仍阻止重复操作，并明确提示本次未执行，保留选择；不排队或自动重放。用户现场此前具体先行操作未知，不能断言此复现就是现场原因。

只划选已保存批注或打开空白输入不构成草稿；已有批注进入编辑但文字与用途均未变也不再误判为草稿。真正未保存的批注、共同意见、候选或原文草稿阻止批量接收时，通知提供“定位”，重新核对项目、批次、审核项与版本后显示当前编辑处，不写入、保存或丢弃草稿。过期通知不跳转；真实正在进行的操作明确报忙碌而不冒充草稿。`BO-headless3/4` 实际渲染产品审核页及测试宿主消息桥，核划词、空输入、未改编辑，以及四类修改后定位和草稿保留，exit 0；该夹具的 KaTeX 文件 URI 被浏览器拒绝，本次未验证公式渲染。`BO-regression3` 216 项 exit 0，覆盖首次接收、真实重复写入与锁归属、陈旧版本、草稿与过期定位、原有批量及刷新路径；既有 100 项性能用例按本轮授权范围未执行。测试模拟宿主不代表真实 Stable 完整链。

原 `BO-regression` exit 1：已有交接测试只处理问题选择，未处理随后出现的目的地选择；测试夹具补选 Codex 后 `BO-regression2/3` 通过。`BO-headless1` 等待页面超时，`BO-headless2` 因非安全来源缺少浏览器 `crypto.randomUUID` 而失败；改用被本地路由拦截的 localhost 来源后 headless3 通过。原始失败和截图保留于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BO-*`；未使用真实论文、默认管道或用户窗口，未进行性能测试及删除。

### BN 审核项切换回跳（集中复审通过，已发行安装）

总控集中复审通过，另用产品列表 HTML 实际渲染，退出悬停后核选中背景及 237→238→237→238 鼠标序列，`BN-controller-visual` exit 0；该界面仍非真实 Stable 完整切换链。0.9.107 唯一构建源码 `e744a19107d36303684e61ca86a25af345b2249b`，发行资格、真实隔离 MCP 初始化、工具列表与上下文读取、发行工具七项均 exit 0；`scripts/build.py` 正式运行一次 exit 0。附注标签 `v0.9.107` 对象 `2e85e25455928c5b5e9c01d0b59616063b4b7c98` 指向构建源码，注释记录双包摘要。[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.107) 非草稿、非预发行，三附件 API 摘要与本地一致：VSIX `8a2ce3beed12ec61c69e29114028c99e83f56f8994bb19ab77bf13755bf04d23`，源码包 `78dea9a9ebb69529a7b99cbac2828b51e7f664505a6488f3c6dfbf5b15851148`，SHA256SUMS `98627fbd478cb0cdd32f20e181be9f1ffb24f848b4f8be9a121646642a7b8bfa`。同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest、登记核为 0.9.107、source=vsix、pinned；安装出现 Node DEP0169 警告。证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BN-delivery-*`。未重载或重启活动宿主和 MCP，加载状态未知；未做包后冒烟，三个未跟踪根目录保持原样。

普通点击同项目已加载的审核项时复用经状态、源文件和编辑缓冲校验的卡片；失配仍走实际 inspect。切换期间阻止后台刷新把高亮抢回旧项，取消草稿切换或失败时恢复实际当前项。列表普通点击仅更新选中状态，已有展开祖先的定位不重画；原有复选、修饰键、键盘和刷新路径保留。`BN-red` 在旧路径重现旧项选中序列；`BN-node1` 12 项、`BN-node2` 23 项 exit 0，覆盖点击、草稿取消、并发刷新、多选和版本等。`BN-headless3` 用产品实际生成的列表 HTML 及测试消息桥，在无头浏览器真实鼠标点击，DOM 选中序列为 237→238→237→238，刷新未回跳，Ctrl 与复选检查通过，exit 0；截图已实看。该测试不覆盖 Stable 宿主或中央工作台，中央卡片和取消草稿复用上述集成测试。

界面限制：`BN-ui1` 缺 Workshop 未激活；`BN-ui2` 无法定位嵌套 frame，未点击。`BN-ui3` host/observer exit 0、私有桌面关闭，但截图显示两次坐标点击未切换，不能作为通过证据；外层 runner exit 1，默认输入桌面始终 Default，但前台 HWND 前与中后不同，来源未知，不能排除联动，已停止新启动。`BN-headless1` 等待空树可见而超时 exit 1；修正为等待节点存在后 `BN-headless2/3` 通过。上述证据及失败保留于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BN-*`；未操作真实论文，未做性能测试、构建、发行或安装。

0.9.105 正式发行安装：唯一构建源码 `909087f2218cacf87232a72cfb6fa20c523f60ba`，`scripts/build.py` 正式运行一次 exit 0；附注标签 `v0.9.105` 指向该源码并记录双包摘要。[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.105) 非草稿、非预发行，三个附件 API 摘要与本地一致。VSIX SHA256 `f2da3b5b6a44197b4a1d5f00ba435fddce9564b8e61f77c987271b3cfddbaebe`，源码包 `8c5d5ceb0bd01c2c4f918a0ba3bd690ee1ca71d1c9df881699a41436f2310bee`，SHA256SUMS `dbe98a31d26de7536f9605718aceb0a7b9ae96c20e7a8d19807f6636d3f923a1`。包内源码成员与该提交一致，所需运行资源及源码测试入包，仓库根三个未跟踪夹具目录未入包。

同一 VSIX 经 Stable CLI 无 force 安装 exit 0；CLI、manifest 和 extensions.json 核验脚本 exit 0，登记为 0.9.105、source=vsix、pinned。安装出现 Node DEP0169 弃用警告；初次只读探测的 CLI 路径不存在，已查明真实路径。发行证据位于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BKBL-delivery-*`。未做包后冒烟或重载、重启活动宿主和 MCP，加载状态未知。`extension/`、`extensions-empty/`、`profile/` 保留未跟踪。BK 前台变化来源未知、BL 首次选区失败与旧 PDF 缓存造成的更新失败及真实论文宏未验证等限制保留于下文。

现任唯一执行者 local/01a2429e-e6b1-7321-baf5-ccc03c1aaf74 接替已停写并释放全部租约的 local/01a23cbb-2a04-77d0-9dcf-462b5984add0；自身 gpt-6.1-terra/high 实核 match/continue，旧聊天已结束并归档。结案提交仅更新记录，构建标签仍指向上述源码；交包后归还全部租约。

发行前历史预核：BK、BL 与 BL-R1 集中复审通过，功能基准 `adcd49e1af0f34d280d6e7bec8fb484a3752ed08` 与当时远端一致，0.9.105 本地及远端标签、正式 Release 和输出目录当时不存在；当时最新正式发行和安装版本为 0.9.104，登记 source=vsix、pinned。`BKBL-delivery-checks` 的版本及运行资源闭包、真实隔离 MCP initialize/list/read_context 和七项发行工具检查均 exit 0；业务进程连接前核专属 FakeHost、精确虚构根及非默认端点。

### BL 连续修订标记

BL-R1：集中复审的真实红例中，Windows CRLF 双换行被误合并为单宏，原纯函数断言 exit 1；同类原文段落判断也受影响。两处现在识别 LF 和 CRLF 的空行（含空格／制表符），仅单个换行时保持原始 CRLF。`BL-r1-mcp1` 虚构项目用真实产品 CLI 同 ID 返修生成三个 CRLF 候选，再逐一调用实际预览：空行及空白行保持原样，单换行合并且原 CRLF 不变，预览前后状态和源码一致；四个子进程与脚本 exit 0，连接前均核专属 FakeHost、精确项目及非默认端点。六项纯函数 exit 0；本返修未重启窗口，复用此前界面证据。

新建和同 ID 返修使用相同的保守自动转换；工作台单个已保存候选可预览后明确保存，原 ID 和批注旧版本选区保留，保存不接收、不写正式正文。自动转换只处理明确独立段落、同名顶层连续调用及可确认的纯颜色一元定义，检查确认的静态输入链；目前支持 article、xcolor 和有限已知命令，其他模板保留原文。已有待审候选可单独进行结构预览：宏语义未知时明确列出宏名，提示仅在作者核实它是单参数纯颜色标记时才保存，并保留旧版选区批注。部分重合、原文已有标记、公式、边界不明和精确履行／证据定位保守不改。未检查真实论文或其宏，不能断言实际模板能够自动合并；外部 Agent 是否遵循写作建议亦未验证。

`BL-mcp6` 使用专属 FakeHost、精确项目和非默认端点，真实 stdio 在虚构 report + amsmath 正文提交逐句标记并同 ID 返修，自动路径均保留三层；同次虚构 article + xcolor 回复的两次读回为单一宏及原换行，均未改源码，进程 exit 0，四次 A/B/C 完整文本核对 exit 0。`BL-ui3` 对 report + amsmath 的既有候选实际鼠标打开编辑、预览，实看宏名、核实要求、单宏和换行，明确保存；真实 stdio 读回同 ID、未接收及原批注身份和旧版本选区，readback exit 0；host/observer/runner 均 0，前中后默认输入桌面采样一致，私有桌面关闭。`BL-ui2` 覆盖可自动核实模板的同一路径。之后为预览草稿增加输入链版本保护：`BL-stale1` 实际预览后将虚构宏颜色改动，原版本候选保存被拒、状态不变，预览 exit 0、预期拒绝 exit 2、检查脚本 exit 0；重新预览后保存 exit 0，保留同 ID 且未写正文；工作台定向测试验证版本随保存传递。GUI 保存触发原有自动 PDF 更新，复制夹具的旧缓存引用另一测试根，PDF 子进程 exit 1 并报告缓存越界；未清理或更改旧缓存，不能把该 PDF 更新算通过。`BL-pdf1` 在虚构 xcolor 模板上分别运行 pdflatex，前后均 exit 0，抽取文本一致且 PDF 内容均有红色设置；无关的原引用未定义，仅比较该例，不代表真实模板。纯函数五项及工作台三个定向 Node 测试 exit 0，覆盖嵌套、转义、空行、公式、未改文字、重定义、未知输入、显式预览、警示草稿和精确定位保留。

首例 `BL-mcp1` 夹具将 CRLF 行尾当作一字节，prepare_block 真实返回安全边界错误、外层 exit 1；新目录修正后成功。`BL-mcp2/3` 和 `BL-ui1` 的早期源码未检查标记外邻段是否独立，相关通过证据仅保留作过程记录，不用于最终边界结论；添加相邻段不合并检查后使用 `BL-mcp4/5` 和 `BL-ui2`。`BL-ui1` host/observer/runner 0、私有桌面关闭，同样出现复制缓存导致的 PDF 子进程 exit 1。一次 UI2 准备时 PowerShell 引号解析错误 exit 1，发生在业务调用前，原结果保留，之后用直接复制完成准备。未删夹具、缓存或截图。

### BK 批注交接默认目的地

新增用户级 `localLatex.feedbackHandoffDestination`，默认每次询问，可选当前 Codex 输入区或打开附件供其他 Agent 手动使用；仅影响批注交接，不自动发送。不可用的 Codex 接口明确报错并保留批注，不切换目的地；现有状态验证、批注集合及重试不变。定向 Node 六项 exit 0，覆盖三种设置、用户级优先、不可用及验证失败不误送、同项集合与重试。

`D:/latex-writing-checks/review-pdf-insertion-20261201/BK-ui1` 私有 Stable 中实际搜索设置并选择 Codex，点击一条批注直接生成一份含本项五条、无其他项的附件，界面显示数量且没有目的地弹框；虚构项目、专属 profile/shared-data、非默认管道，业务子进程先核 FakeHost 和精确根。host/observer 0、私有桌面关闭且无残留，但外层 runner 1：默认前台窗口前中同一、结束后改变，来源未知；两个默认 PID 均不同于夹具的私有窗口 PID，不能排除其他联动。保留日志与截图，暂停新增界面启动并交总控裁定。

BI、BJ 与 BI-R1 集中复审通过。发行预核：功能基准 `09fbfba217fb09623b0fb684279ae8e3b57c91d7` 与远端一致，0.9.104 标签、Release 和输出目录不存在；最新正式发行及已安装版本为 0.9.103。按授权准备 0.9.104，实际结果以发行与安装记录为准。

正式交付完成：唯一构建源码 `2c962fbff20af7c0f2fe96d01db4e7862c807f29`，`scripts/build.py` 正式运行一次 exit 0；两个包全部源码成员与该提交逐项比较一致，运行资源包含 Agent 交接、PDF 和 MCP，源码包包含新增两项测试，未收仓库根测试夹具。附注标签对象 `66690388b603621dd4c19a159af78041ef721c5c` 指向该源码并记录双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.104) 非草稿、非预发行，恰三附件 API 摘要与本地一致。VSIX SHA256 `c722119b211dae05a64a851a9ff38b4d7089a10ce8ca641ce3a53f582af95871`，源码包 `612ab7c1f84cc8282292f7c9a2261162e9d860f2b734048bd1f6193461ad7258`，SHA256SUMS `3337c113930610106e5a489b18febc2cadbd1589ded5b20ef36b813ecbbd6b33`。

同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest 和登记核为 0.9.104、source=vsix、pinned；安装出现 Node DEP0169 弃用警告。未做包后冒烟或重载、重启活动宿主和 MCP，加载状态未知。测试准备误建的三个仓库根目录仍未跟踪并原样保留；其他失败和实际验证范围见下文。发行日志位于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BI-delivery-*`。

发行资格首次 `BI-delivery-checks` 的 MCP 进程 exit 0，但虚构项目缺少关联问题文件，read_context 返回错误，检查脚本 exit 1；补入另一虚构夹具的同名文件后以新目录 `BI-delivery-checks2` 重验，版本及运行资源闭包、真实隔离 MCP 初始化/工具列表/read_context、发行工具七项均 exit 0，原失败保留。初次尝试的 VS Code CLI 路径不存在，查明已安装路径后使用实际路径；未改用户配置。

### BJ 审核项批注交接与 Agent 文案

交接以所选审核项为单位展开当前有效批注，保留身份、版本、用途、范围及暂留等上下文；保存并交接先保存，失败重试重新读取。明确多项选择不扩到其他项。通用操作使用 Agent 文案；交接时明确选择加入 Codex 输入区或打开附件手动交给其他 Agent，不自动发送或使用系统剪贴板。新增运行资源及测试已登记到源码包和检查清单。

`D:/latex-writing-checks/review-pdf-insertion-20261201/BJ-ui3` 在私有 Stable 对同一项不同单条批注点击交接，两份真实生成附件相同，包含 A、B 和整项三条，不含另一项；host、observer、runner 均 exit 0，前台窗口前中后一致，私有桌面关闭。观察器首次点击过早，实际选择窗口出现后由测试操作者在私有桌面补点；曾误打开虚构项目的终审要求页，未保存更改。截图实际显示 Agent 按钮、交接目标及数量。

`BJ-ui4` 从真实界面新增批注并选择保存交接，夹具故意让首次添加附件失败；再仅保存一条新批注后点击重试，附件有同项五条且各一次，不含另一项。真实 stdio 初始化、read_context、按附件参数 read_feedback 均成功读回五条及其范围，`stdio-result5.json` exit 0；无实网模型。host 和 observer 均 exit 0、私有桌面关闭且前台窗口一致；外层 runner 因指定截图路径未由观察器创建而 exit 1，另存的各步实际截图及日志完整保留。业务子进程在连接前核 FakeHost、精确虚构根和专属非默认端点，shared-data/profile 独立，翻译关闭。

`BJ-ui5` 补做鼠标悬停并停留后截图，未捕获原生提示；host/observer 0、私有桌面关闭且前台一致，外层 runner 因同一截图路径检查 exit 1。随后使用面板内可见的悬停及键盘焦点提示，`BJ-ui6` 私有 Stable 实际鼠标悬停截图显示本项五条、交接方式和不自动发送；host/observer/runner 均 exit 0，私有桌面关闭且前台一致。键盘焦点样式使用同一提示，未另实测键盘。

`BJ-ui1` 首次单条交接附件及真实 stdio 三条读回有效，后续交互观察器等待超时，host 0、observer/runner 1；stdio 首次因隔离支持未允许入口在连接前退出 93，第二次因虚构问题文件缺失失败，补齐后第三次 exit 0。`BJ-ui2` 缺少私有 LaTeX Workshop 依赖，扩展未激活，host 0、observer/runner 1，测试窗口已关闭；均保留原记录。定向 Node 检查覆盖批注展开、版本和用途、失败重试不重复保存、目标选择及其他 Agent 不误送 Codex，exit 0。未运行性能、删除测试或发行。

本批执行中误用 Delete File 后立即 Add File 重写刚复制且尚未运行的 `BJ-ui1/observe.js`，违反本单不删除约束；原副本 `BI-ui4/observe.js` 保留，目标已重建。未删除产品、既有证据或真实资料，后续未再删除。

### BI 全部 PDF 的打开、定位和更新

BI-R1（返修计数 1）：工作台和旧定位命令均以作者已确认角色的编译根推导本项目可复用的 PDF 身份；定位只打开目标页，并与全部打开共享同宿主的打开队列，避免同时检查导致重复窗口。无已确认角色时不猜其他 PDF，原定位入口仍可用。目标版本、字节和 SyncTeX 校验沿用原规则。

`D:/latex-writing-checks/review-pdf-insertion-20261201/BI-R1-ui3` 使用专属 profile/shared-data、私有桌面与管道，业务进程连接前核 FakeHost 及精确项目根。真实打开四份后关掉正文审核页，再从工作台点定位：原组 6 中另外三页的实例 7、8、9 不变，只补回目标实例 11 并激活；实际 Workshop 客户端收到该 PDF 第 1 页及坐标的 SyncTeX 消息。host、observer、runner 均 exit 0，私有桌面关闭、默认前台窗口前中后一致。实看浮窗截图可见四标签，但私有桌面的 PDF 内容区域仍为空，Workshop 接口未提供最终页面落点回执，不声称已视觉确认定位标记。三项定向测试覆盖关闭目标时同组锚点和首次、已有窗口的并发打开；首次并发测试初次错误假定文件访问同步而失败，改为等待实际入口后通过。旧 stale/单项路径回归通过。

`BI-R1-ui1` 因未准备虚构角色状态，无法触发四 PDF，host 0、observer/runner 1；`BI-R1-ui2` 成功实际补回同组目标，但夹具遗漏 SyncTeX 监听，host 0、observer/runner 1，后续 ui3 补齐。另一次夹具 setup 因脚本 __file__ 指向工作目录，在仓库创建未跟踪 `extension/`、`extensions-empty/`、`profile/` 等测试目录后 exit 1；未覆盖受跟踪文件，依不删除约束保留原状，未暂存。一次过宽的 Node 测试名筛选误运行一条 batch delete 用例，违反本轮不运行删除测试约束；该例只删除内存模拟对象的属性，没有文件删除，整次 33 项 exit 0。实际失败及相关日志保留，不将无关用例列作本返修必要验证。

按已确认角色与编译根分别生成审核版和最新已保存源码原版；无待审项的文档可生成干净审核版。四目标并行编译，使用既有父目录锁和各自生成目录，短发布步骤协调；单个父目录锁失败不妨碍其他父目录，失败保留现有产物。首次只生成缺失目标，更新不另开标签，仍保留旧单文件及自动更新入口。工作台切换项目或决定变化会停止旧请求；登记只绑定仍有效的具体 ID 与版本。空审核页也提供两项 PDF 操作。

`D:/latex-writing-checks/review-pdf-insertion-20261201/BI-ui7` 私有 Stable/Workshop 真实鼠标操作，host、observer、runner 均 exit 0，独立 shared-data/profile 与专属管道、FakeHost 及精确根前置检查，私有桌面关闭，默认前台 HWND 前中后一致。一次打开四个实际 PDF，重复及打开中再点保持同一浮动标签组和同一实例；关闭两原版后只补回两页，原有审核标签实例不变；虚构源码保存变化后，实看菜单中启用的“更新所有 PDF”再点击，四份均实际重建且原标签实例不变。提取 PDF 文本核两份各自含新保存文本，只有各自审核版含本文件候选，原版不含待审候选。真实 Workshop 客户端收到正文、回复对应审核 PDF 的 SyncTeX 页与坐标；该接口未提供前端落点确认。浮动窗口 PrintWindow 截图显示四个持久标签，但私有桌面的 PDF 嵌入渲染区域为空，不能以该截图证明可见页内容；文件内容另以 PDF 文本核验。完全独立扩展宿主的手动窗口不可见，不以历史 viewer.json 冒充存活。

`BI-ui4` 同样核打开、重复、关闭补缺、定位及更新后实例，host/observer/runner 0；更新时源码未变化。`BI-ui5` 显示四标签，host/observer 0、私有桌面关闭，但默认前台 HWND 中途变化、原因未知，外层 runner 1；总控只读核对该前台 PID 不属于测试宿主。`BI-ui6` host 0、observer/runner 1：两种定位的真实客户端发送已记录，观察器在文件变化后等待第二次批编译超时，未触发第二次 batch；ui7 等待刷新并实看菜单后完成。ui6 独立重编首试误把展示版本 v1/v2 当内部版本，审核两目标拒绝、原版两目标成功；读真实版本后四产物验证 exit 0。`BI-ui1` 至 `BI-ui3` 及 `BI-pdf1` 的探索、初败、真实日志保留，ui2 虚构角色包含第三文档，ui3 观察器等待状态不匹配，pdf1 一项旧版本被拒。截图及日志均保留，未做清理。

`BI-node1` 定向原有单项 PDF 队列、过期、自动更新与反向定位，以及新项目切换、决定期间旧请求和空态路由检查通过；初次未设测试根使 Node 退出 1，补根后旧测试中历史 viewer 地址断言需按不再依赖旧登记的实际路径更新，随后通过。`review_pdf_batch_test` 模拟一处父目录锁竞争以核另一目录仍成功，exit 0；真实四目标编译重叠由 ui7 记录。未做性能、删除测试或发行；测试夹具禁用原有缓存清理，产品原生命周期仍保留。

`BI-stateless1` 在没有审核状态的虚构项目实际批编译干净审核版与原版，均含已保存正文且没有创建审核状态，exit 0；业务子进程连接前核精确项目、FakeHost 和专属非默认端点。无状态路径在 ui7 后定向补齐，不声称另做了界面验证。

### BH 投稿修订标记粒度

BH 通过总控最终复审。发行预核：远端 master 为功能提交 `1b78c8ecff7dbef4e03adbb86bc220611f4205f6`，0.9.103 本地及远端标签、Release 和输出目录不存在，最新发行及已安装版本为 0.9.102。

正式交付完成：唯一构建源码 `b0909ec2d9a8cce332017fb73ab7b11b7a3dc63e`；版本与运行资源闭包、真实隔离 MCP 初始化/工具列表/read_context、发行工具七项及唯一 build.py 构建均 exit 0。两份写作规则与相关运行模块在 VSIX 和源码包中与源码一致。附注 tag 对象 `7b27f35eaedaf901cea91521b14341ae21d6265b` 指向该源码并记录双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.103) 非草稿、非预发行，三附件 API 摘要与本地一致。VSIX SHA256 `835961a874a4dfcffeb43d3c65b79b9e2c39c6491fa1ae3d6874ef3611d0448e`，源码包 `376b6bd605645f9c2b523aad8c8a8375c127fb34e7fcd5b2e57d860571e1099e`，SHA256SUMS `1cfdabac1c96939ac0edf1b97415d43bf7f1e3ecb2179d6047c224c3930854f9`。

同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest 和登记核为 0.9.103、source=vsix、pinned；安装出现 Node DEP0169 弃用警告。日志及元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BH-delivery-*`。未做包后冒烟，未重载或重启活动宿主及 MCP，加载状态未知。

核心 `get_instructions` 加载的候选规则及 writing 模块均明确既有宏、整段单标记、逐句换行、局部变化和模板宏边界；界面交接沿原有 get_instructions 协议读取，所有 propose、rework、批量 submit 共用该核心规则。区分作者启用的投稿修订标记与插件审核显示，未新增宏、解析器、自动合并或旧候选迁移。

`D:/latex-writing-checks/review-pdf-insertion-20261201/BH-mcp2` 经真实隔离 stdio 首次 read_context、get_instructions、角色确认、prepare 和 propose：虚构正文、回复各提交多行单一 wrapper 并逐字读回；另一正文先提交逐句 wrapper，再沿同一 ID 返修为单一 wrapper，逐字读回；候选写入及返修未自动接受，准备固定块后的源码不因候选写入改变。host exit 0，child 在业务前核专属 FakeHost、精确根和非默认端点。`BH-mcp1` 为前一有效两项版本。模拟候选不证明外部模型每次遵循。

`BH-ui3` 私有 Stable 实际显示上述正文返修和回复候选，逐图实看两句分行而各只有一对 wrapper；host/observer/runner exit 0、私有桌面关闭、默认前台窗口前中后相同。使用专属 shared-data/profile 和虚构项目，翻译关闭；UI 夹具仅保留这两项候选供浏览。`BH-ui2` 同样 exit 0，回复显示完整但首次截图正文被滚动区域裁切，故补做 ui3。`BH-ui1` host 0、observer/runner 1：观察器未找到嵌套 webview，实际截图仅显示正文首行；保留日志和截图。`BH-tex1` 以虚构非 long 宏测试同段内换行编译 exit 0、跨空行预期失败 exit 1，不能据此推断其他模板的宏能力。

执行中误用 Delete File 后立即 Add File 重写了刚复制且尚未运行的 `BH-ui1/observe.js`，违反本单不删除约束；原副本 `BG-ui2/observe.js` 保留，目标路径已重建为本轮观察器。未删除产品、证据或真实资料；后续未再删除。

### BG 底部批注层级

BG 通过总控最终复审。发行预核：远端 master 为功能提交 `1df897435a7938a3a205e0f6164dc5c7ea756ffe`，0.9.102 本地及远端标签、Release 和输出目录不存在，最新发行及已安装版本为 0.9.101。

正式交付完成：唯一构建源码 `4303128b2b94a8d5c46c76351ab90deccec80346`；版本与运行资源闭包、真实隔离 MCP 初始化/工具列表/read_context、发行工具七项及唯一 build.py 构建均 exit 0。受影响运行模块与源码在 VSIX 和源码包中一致，相关测试包含于源码包。附注 tag 对象 `9b02fd8e7ded7ba0501b130ea067f206eea72be5` 指向该源码并记录双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.102) 非草稿、非预发行，三附件 API 摘要与本地一致。VSIX SHA256 `0a36a32b81ff3513bf37b665398bc4343f65d0e5e0f4d62d8272ef1e6a42bfb9`，源码包 `b346f4263eb415bf04397ba13392dec2d91089e1fcd94061ced09e0ce343ac5d`，SHA256SUMS `ccc715230c1086b4aadfeec503357c15d16952a6fd971faaf6caf0098a5148f1`。

同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest 和登记核为 0.9.102、source=vsix、pinned；安装出现 Node DEP0169 弃用警告。日志及元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BG-delivery-*`。未做包后冒烟，未重载或重启活动宿主及 MCP，加载状态未知。

仅调整列表视图：批注文字相对审核项明显右移，使用 VS Code 主题色细树枝，末条在自身中线收住；无批注的候选不增加树枝。原有树行、复选框与导航事件保留。`node --test src/review_list_view.test.js` 三项通过、exit 0，覆盖已有 Ctrl/Shift、复选框混用和版本身份。

`D:/latex-writing-checks/review-pdf-insertion-20261201/BG-ui2` 使用虚构项目、私有桌面、专属 profile/shared-data、非默认私有管道，业务子进程连接前验证 FakeHost 和精确项目根。Stable 中实际点击折叠、展开并勾选父项；逐图查看三个截图，确认两条批注缩进、末条树枝收住且不伸入下一文件，父项勾选计数为 1、另一项未勾选。host、observer、runner 均 exit 0，私有桌面关闭，默认前台窗口前中后相同。实际只在默认深色主题查看，其他主题使用 VS Code 主题色，未逐一实测。未运行性能、删除或无关后端测试。

首次 `BG-ui1` 的 host 和 observer exit 0，但 runner 因默认前台窗口前后不同而 exit 1，原因未知；保留全部日志和截图，不将其作为前台未变的证据。随后在全新隔离夹具完成上述 ui2 验证。

### BF 底部仅显示待审项

BF 功能通过总控最终复审。发行前核实基线 `f3195b1721326b22c1a28aa7d2ff3607137208cc` 与远端一致，0.9.101 本地/远端标签、Release 和输出目录不存在，最新发行及已安装为 0.9.100；按授权准备唯一构建和同包安装，实际结果另记。

正式交付完成：唯一构建源码 `846440634e8d00d48f734fbc1f3995781fc429dc`；资格、隔离 MCP 初始化/工具列表/read_context、发行工具七项及唯一 build.py 构建均 exit 0。受影响运行模块与源码在 VSIX 和源码包中逐项一致，相关测试也包含在源码包。附注 tag 对象 `0270c6e6273586e156077fd9b2d759dd21fd2a04` 指向构建源码并记录两包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.101) 非草稿、非预发行，三附件 API 摘要与本地一致。VSIX SHA256 `37bce8db93e48675c37ba8846dedb579f74d8c8c8990f4ccb34aed8ff862d071`，源码包 `1497cacefbaea13aa3b95de44f63d917ba432c214f278ffb70def1e25c569762`，SHA256SUMS `468243fe1de4929b52524bd33b6cecaa98748051e40649be3260e905fae7355e`。

同一 VSIX 经 Stable CLI 无 force 安装 exit 0，CLI、manifest、登记均为 0.9.101、source=vsix、pinned；安装出现 Node DEP0169 弃用警告。命令、日志及元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BF-delivery-*`。未做包后冒烟，未重载或重启活动宿主及 MCP，加载状态未知。

底部目录始终按文件展示待审/返修项，共享候选只出现一次；不再显示独立“查看问题”或按问题分组，无候选显示空态。勾选、批注、暂缓和需复核状态保留；点击准确项在当前审核模式定位，问题身份、中央浏览及 MCP 关联未迁移或改写。

BF-ui2 虚构项目将一个候选关联两个问题，并保留另一无候选问题：私有 Stable 实际勾选、点击、切换问题/段落模式，截图显示底部始终只有同一项且勾选保留；拒绝末项后源码和回复不变、底部显示空态。前后真实隔离 stdio 的 read_context、list_review_questions 和两次 read_review_question 保留两项完整问题身份，第三个问题及正文、回复文件身份仍可读。host/observer/runner 及前后 stdio 均 exit 0，三个截图逐一查看，私有桌面关闭，默认前台 HWND 前中后相同；测试宿主使用专属 shared-data、profile 和非默认端点，业务子进程连接前检查 FakeHost 和精确根。BF-node2 定向 25 个相关用例 exit 0，另 review_list_view 三项 exit 0；BF-node3 两项导航回归 exit 0。不跑性能、删除、构建或发行。

首次 BF-ui1 实际底部显示正确，但观察器未找到嵌套 webview，host 0、observer/runner 1；保留截图、日志及目录。ui2 使用私有桌面上的真实鼠标操作完成验证。未触真实稿、用户窗口、真实历史库或默认审核管道。

### BE 正式交付

BE1–BE3 及 BE-R1 通过总控最终复审；0.9.100 的本地和远端标签、Release 及输出目录预核不存在，远端 master 为功能基线 `898e8d1e3898ed0e24585ac40f96c2e38bcf75dc`，已安装及最新发行均为 0.9.99。按原授权准备一次正式构建、发行和同包安装，实际结果以交付记录为准。首次 PowerShell 只读查询最新发行时可执行路径未引用而 exit 1，修正后返回 v0.9.99。既有共享历史库隔离偏差、UI 失败与实际验证边界保留于下文。

发行资源核对发现源码包清单遗漏现有 `review_list_view.test.js` 和本轮 `final_review_requirements.test.js`，已补入清单，保留源码和测试；运行资源包含受影响模块，不改变运行行为。

正式交付完成：唯一构建源码 `8bf18e7c15576640736d58fafd1a32a063302a2c`；资格、实际隔离 MCP 初始化/工具列表/read_context、发行工具七项及唯一 build.py 构建均 exit 0。两包中 bounded_select、final_review、MCP 等受影响运行文件与源码一致，源码包含两个补入的测试。附注 tag 对象 `f437215a821cbd257b9babff017b5e69b9a8b2d7` 指向唯一构建源码并记录两包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.100) 非草稿、非预发行，三个附件 API 摘要与本地一致。VSIX SHA256 `6bc6318fe9fa723ee30d704f219bbc975fd722d69b95181934e259b0510bc225`，源码包 `fff6c8846cccee6d1a68b5b67d4534576f138b4143937b9f4156bffdad2ba0ce`，SHA256SUMS `20edf54002731cbe9cdc8400ee591b10be871287422942d0a55d53ad78e1b456`。

同一 VSIX 以 Stable CLI 无 force 安装 exit 0，CLI、manifest、登记均核为 0.9.100、source=vsix、pinned；安装出现 Node DEP0169 弃用警告。命令及日志在 `D:/latex-writing-checks/review-pdf-insertion-20261201/BE-delivery-*`。未做包后冒烟，未重载或重启活动宿主及 MCP，加载状态未知；旧共享历史可能写入夹具路径和 UI 失败继续按下文披露。

### BE-R1 要求并发与最终审核交接

项目与个人要求各自保存显示时的版本和原有条目，保存另一栏不改变本栏基线；有并发变化时拒绝覆盖、保留草稿，作者可显式重读该栏。成功提示和失败提示分开；默认无并发的两栏连续保存仍可用。交接先调用 read_context，再读取角色及全文；无审核状态明确不传 state、不调用需要 state 的问题枚举，有状态则按确切身份读取问题。

最后收口明确无状态交接使用附件已列出的论文要求，不再要求调用必须提供 state 的 read_paper_background；该句及错误状态提示为界面实测后的文案修正，未另启 Stable。

BE-R1-node1 的受影响三组 205 项 exit 0，包含双向并发冲突及重读、普通连存。ui4 的真实隔离 stdio 在要求编辑器打开时新增个人规则，随后界面保存项目栏、旧个人栏保存被拒，草稿仍在，显式重读后显示新规则；该进程后续定位步骤因观察器点在链接标签而非链接超时，整体 host 0、observer 1、runner 1，成功部分和截图保留。ui6 在私有 Stable 对真实初查报告中的中文文件链接 Ctrl 单击，打开 `章节.tex` 第 1 行，host/observer/runner 均 exit 0，截图逐图查看。ui8 有状态项目实际点击最终审核产生交接，host/observer/runner 均 exit 0；随后修改虚构正文为“没有该虚构特征”，真实隔离 stdio readback2 按交接先 read_context、读角色及全部目标文件、列出并读取 R1-Q7 和插件规则，取得正文与回复中“已增加该特征”的相反文字，以及重复线索；这是数据可读性验证，不冒称模型已做语义判定。ui4 无状态附件对应的隔离 stdio readback2 按附件文件清单先读上下文、角色、完整正文/回复/子文件和规则，未传 state、未枚举问题、未创建 state，exit 0。实际 UI 与 stdio 的源码均为本轮副本；未调用真实 AI。

其余首败：ui1 在 webview 重建期间观察器访问已脱离 frame；ui2 启动前 OpenInputDesktop 返回 error 5，原因未知、未创建窗口；ui3/ui5/ui7 观察器未识别已经显示的页面而超时，ui3 前台 HWND 前后变化原因未知，私有桌面已关闭；ui4 的错误点击及 ui7 夹具脚本初次生成错误均保留，后续未覆盖目录。ui6/ui8 均指定私有 shared-data/profile 且前台 HWND 不变；各业务子进程按专属根、FakeHost 和非默认端点在连接前检查。无删除、性能、构建或发行。

### BE3 可选最终审核

普通及无候选审核页提供最终审核和要求编辑。使用已确认角色及实际输入子文件的最新保存内容，本地报告完整纯文本行的重复线索和位置，合理引用或模板仍需判断；其他语义、适用 SKILL 与实际 PDF 版面明确标为未核。完整要求和已启用的项目、个人规则加入 Codex 输入区，由作者发送，不自动修改或接收。项目规则沿用论文背景的修订号，个人规则沿用个人提示词身份及修订号；可修改、停用默认规则或新增要求，不覆盖其他资料。

BE3-mcp1 在虚构项目的真实隔离 stdio 双向保存、读取项目和个人要求，扫描确认正文、回复和子文件，实际返回子文件与主文件的两处重复线索；关闭重复检查时不产生线索，源文件未变。BE3-ui2/ui3 实际点击编辑并保存项目要求，ui3 通过隔离 stdio 写入个人要求，再点击最终审核，实际交接含两者及两处位置；ui4 实测最终审核、编辑、再次审核。截图均逐张查看，host/observer 均 exit 0，前台 HWND 不变、私有桌面关闭。BE3-ui8 测试无审核状态项目：实际点击最终审核产生结果和交接，正文、回复列为目标且未创建审核 state；host/observer exit 0，桌面关闭、前台不变。其总 runner 最终 exit 1：沿用的旧断言期待 host-result.json，但该夹具成功路径没有生成此文件；不能把总 runner 记为成功。BE3-node7 对实际改动的三组 Node 测试 203 项 exit 0；本地初查不能代替模型对跨文件语义或 PDF 的审核，也未证明外部模型一定遵循交接。

首败保留：ui1 编辑器返回不可序列化对象，已改为不回传；ui5 无 session 时读取不存在的保存位置导致空页按钮无效，定向红例确认后修复，ui8 实测有效；ui7 夹具漏复制 workspace，observer 超时，专属私有窗口经其 CDP 关闭，host exit 0、observer exit 1、桌面关闭；ui7 首次业务启动缺隔离 support 被连接前守卫拒绝，补齐后启动。ui6 的临时诊断副本未启动。首次直接运行 Node 测试遗漏 LOCAL_LATEX_TEST_ROOT，相关夹具报错；node7 使用专属根重跑通过。所有原目录保留。各实际业务子进程连接前验证 FakeHost、精确根和私有端点，Stable 指定专属 shared-data 和 profile，未使用真实 AI、默认审核管道、真稿或用户前台；不构建、发行、删除或运行性能测试。

### BE2 回复与正文审核顺序

退役问题阶段专页及“是否需要修改正文”确认，问题行打开普通问题审核或无候选空态；回复可先准备、返修和显式接收，也可与正文同批决定。正文关联及变化保留为非阻断信息，源文件与候选版本冲突仍受保护。回复交接要求每次按确切问题回查关联最新正文，区分已保存现稿和待审设想；旧例外记录继续读取，不自动写稿。

BE2-mcp1 以虚构项目及实际隔离 stdio 读取确切问题和正文、提交回复候选，修改虚构正文后按同一问题重读并返修原 ID；选区精确为最新正文，返回的上下文另含邻文，未把邻文当选区。BE2-batch2 验证过期版本拒绝及正文、回复同批接收；相关 Node 测试 BE2-check6 共 226 项 exit 0，BE2-python7 和 python8 各五项定向测试 exit 0。UI10 私有 Stable 实际从无候选进入准确问题并点击准备回复，交接包含准确身份和重新读取要求，回复源未变；UI12 从有候选打开问题、显式接收最后回复并显示空态；两次 host/observer 均 exit 0、私有桌面关闭、默认前台 HWND 前中后相同，截图已查看。测试中未调用真实 AI，不能证明外部模型必然遵循交接。

真实失败与边界：BE2-ui1 的角色及 MCP 配置子进程在显式隔离前置检查外运行，加载了私有 FakeHost 和专属管道，但不符合逐子进程检查约束；ui2 的 cwd 守卫拒绝、ui3 观察器未找到列表、ui6 暴露问题切换模式错误，均保留，后续已修正。ui9 复制了旧的隔离支持脚本，启动时守卫拒绝，host exit 0、observer exit 1；ui9 及 ui5/ui7/ui8 使用的 Stable 版本虽指定私有 profile，仍打开默认 VS Code 共享历史库，并尝试读取一个不存在的真实工作区文件，日志显示读取失败；共享历史库可能被写入夹具路径，未检查或修改该用户库，不能称这些运行完全隔离。ui10/ui11/ui12 显式指定各自新建的 `--shared-data-dir`，移除覆盖 profile 的环境变量，日志确认共享库和 fallback 均在本轮私有目录，未见该真实路径告警；业务子进程连接前核 FakeHost、精确根和专属端点。首次 Node 检查缺测试根环境变量失败；python1/3/4/5/6 有旧断言或夹具断言失败，python2 因复制目录已存在而未运行，均保留原日志和结果。未执行性能、清理、构建或发行。

### BE1 分栏动态选择器

问题模式、问题阶段及暂存选择使用受当前面板约束的可滚动动态列表，保留完整条目、既有过滤和准确身份；长路径及文本换行，邻近菜单按面板宽度约束。其他插件自绘选择器为短固定枚举或短版本标识，宿主管理的 QuickPick 由 VS Code 控制。新运行资源列入打包清单。

虚构项目私有 Stable 的 BE1-ui3、ui5 实测不同分栏及问题模式和阶段页展开、准确选择同文件同编号不同原文、键盘选择和 Escape，ui5 列表可滚动、位置处于面板内；各 host/observer exit 0、私有桌面关闭且默认桌面 HWND 前中后相同，截图逐张查看。ui1 因异步页面重建导致观察器 frame detached 失败；ui4 观察器把附加翻译按钮的文字误作正文一部分而断言失败，ui5 修正断言后通过；原日志及截图均保留。BE1-check1 的受影响 Node 测试 201 项通过、exit 0；真实日志和 UI 证据位于 `D:/latex-writing-checks/review-pdf-insertion-20261201/BE1-*`。这些旧 UI 运行尚未隔离 VS Code 共享历史库，隔离限制见 BE2；未调用真实 AI 或默认宿主，未测试性能、删除、构建或发行。


BD 发行完成：0.9.99 唯一构建源码 `681d3e57c024ec31d2824dae596401f8732db4bc`，资格检查、真实隔离 MCP 初始化/工具列表/上下文读取、发行工具七项及唯一 build.py 构建均 exit 0。附注 tag 对象 `8fad69b39bb3d79d8dc391dc2c5353f661c2073a` 指向构建源码并记录两包 SHA256；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.99) 非草稿且非预发行，三个附件 API digest 与本地一致。VSIX `503356e88d855c4711d6e6e87b0c0c8787db2a4a9ba579c7cee28c9893bd0b86`，源码包 `7585f8f76e5c3076cda431c43cc687f68e7c502ae1bff3ae9d3b43f1bd245b69`，SHA256SUMS `6726e7889fcc1a90ca012cd4016be5a1273c96f10e7d74fa7bfbff71ffb5113b`。两包内新列表模块与 MCP 必要资源按实际源码逐项核对一致。

同一 VSIX 无 force 安装 exit 0；CLI、manifest 和 extensions.json 确认 `local-research.latex-writing-tools` 0.9.99、source=vsix、pinned。安装输出的 Node DEP0169 警告保留。实际命令、日志、退出码和元数据在 D:/latex-writing-checks/review-pdf-insertion-20261201/BD-delivery-*；未做包后冒烟，未重载或重启，活动宿主及 MCP 加载状态未知。BD 首次默认管道误访问和其他真实失败继续保留于下文。

BD 发行预核：功能基线 0634b7278b1d7b12842a204eedacbf8658e20c5b 通过最终复审；已安装及最新发行均为 0.9.98，0.9.99 的本地/远端标签与输出目录不存在，Release API 返回预期 404。按授权准备唯一构建、正式发行和同包安装；实际结果另记。

BD-R1（返修计数 1，最终复审通过）：总控在 978f3a4 实测发现勾选 1、浏览 3、Ctrl 选 2 会错误包含 3，且旧版行事件及右键菜单可重新绑定同编号的新版本。已限定仅在尚无显式集合时将首次浏览作为 Ctrl 起点，复选框建立集合会清除该待选起点；界面事件、Shift 可见范围和右键均携带行的项目、状态、批次、编号及显示版本，过期身份不执行，等价版本刷新仍可用。定向测试覆盖两种选择顺序、取消、同候选别名、旧版复选框/打开/Ctrl/Shift 与真实处理器右键参数；相关 Node 测试 201 项 exit 0。

BD-R1-ui1 的私有 Stable 用真实鼠标先普通点 1、Ctrl 点 3 并取消，再勾选 1、浏览 3、Ctrl 点 2，点击批量拒绝后仅 1、2 变为 rejected，3–6 保持 pending；四图逐张实看。host/observer exit 0，默认桌面 HWND 前中后相同，私有桌面关闭；每个业务子进程隔离支持核准专属项目、FakeHost 和私有端点，错误根探针在业务前拒绝。夹具、状态和日志保留于 D:/latex-writing-checks/review-pdf-insertion-20261201/BD-R1-ui1；上批默认管道误访问及原失败继续保留如下。未构建发行或运行性能测试。

BD（待总控复审）：阶段行仅打开准确问题的中央详情，完整显示原文、状态与关联文稿，显式确认仅登记本题无需修改正文；回复须另行准备候选并由作者接收后写入。原生树的选择事件不携带 Ctrl/Shift，无法可靠区分取消与普通浏览；因此底部同一面板采用受控树，复选框、Ctrl 和 Shift 共用显式选择，浏览不改集合，批量命令不以浏览行补选，保留分组、批注、键盘、折叠和右键。真实旧版复现为点击阶段行直接弹确认；用户报告的普通单击为何触发另一题，现有证据不能确定。

BD-ui-green5 和 confirm2 在私有 Stable 实际查看长问题、关联原文、取消/返回及对准确问题确认，确认前后回复正文不变；BD-mcp-response2 以同一虚构项目的真实隔离 stdio 登记角色、准备块、提交并读回回复候选，正文未写入；BD-ui-response 实际接收 B 后才写入 B。该 UI 运行另有夹具对第二项目的角色扫描被隔离守卫拒绝的红色提示，故不称整次运行无错误。BD-ui-webmouse2、webreject、webdelete 分别真实鼠标混用选择、浏览并接收/拒绝/删除，核对仅选定项发生变化；webkeys 覆盖键盘，webphase 核准确问题；webfinal4 使用最终代码真实 Shift 连选、悬停说明及右键，host/observer 均 exit 0、默认桌面前中后 HWND 相同、私有桌面关闭，截图逐张实看。悬停说明的最终界面截图已实看。Node 相关测试 198 项 exit 0，发行资源清单已包含新运行文件，未构建或发行。

真实失败均保留在 D:/latex-writing-checks/review-pdf-insertion-20261201/BD-*：阶段返回最初有状态形状错误，已修复；原生多选曾出现回弹、漏取消和标题动作误用浏览行，后改受控树及独立标题命令。若干观察器因坐标、异步时序或 webview OOPIF 不可直接检查而失败；Node 首次缺测试根目录环境变量失败。BD-mcp-response 首次未指定固定块而失败，response2 按真实契约通过。

BD-ui-webfinal 准备夹具时缺少隔离 support，先导入失败，重试对虚构项目向默认审核宿主管道发送一次 reserve 请求，被宿主拒绝，未执行 apply/finalize，未提交正文；这次访问违反隔离边界。原目录及日志保留，未重放。后续新夹具在同进程业务前核实支持模块、FakeHost、准确项目根和专属非默认端点，缺支持和错误根的探针均在业务操作前失败；webfinal2 的宿主启动因未注入原夹具的隔离 MCP 配置而未就绪，观察器超时，已结束该私有宿主，默认桌面 HWND 未变、私有桌面关闭；webfinal3 补齐夹具配置后通过；webfinal4 的 FakeHost 项目根收紧为精确匹配后再次通过。未触真实论文，未跑性能测试。

BC 发行完成：0.9.98 唯一构建源码 `b92e259be3df9a0597e7c3e27e3fe525b211d6c3`；资格检查、隔离 MCP 一项、发行工具七项及唯一 build.py 构建均 exit 0。附注 tag 对象 `cdfb4dc6decdcbf2eb02d4a062546412b3bd6fd6` 指向构建源码并记录 VSIX 和源码包 SHA256；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.98) 非草稿且非预发行，三个附件 API digest 与本地一致。VSIX `04f51bd214147b2dcd91d02eea60b06f88f1322230c283d3500c65d05a428d8f`，源码包 `9452ad72441ce7d94817e6d2ba3d7b233305154b4db8a0e8fe4b8aba73b9b7cb`，SHA256SUMS `5e4657fa98ca6b242febccbc5e2cd3441ccec2052d4c3265e739630bddb92720`。

同一 VSIX 无 force 安装 exit 0；CLI、manifest 及 extensions.json 核实 `local-research.latex-writing-tools` 0.9.98、source=vsix、pinned。安装输出的 Node DEP0169 警告保留。实际命令、日志、退出码及元数据在 D:/latex-writing-checks/review-pdf-insertion-20261201/BC-delivery-*；未做包后冒烟，未重载或重启，活动宿主和 MCP 加载状态未知。

BC 发行预核：BC1–BC6 及 BC-R1 总控最终复审通过，功能基线 3de5f611e16ea2c685b7e4173c55ac8149e15e7f；最新已发布并安装 0.9.97，本地及远端 v0.9.98 标签、目标输出目录不存在，Release API 返回预期 404、exit 1，远端 master 与基线一致。按授权准备一次构建、正式发行和同包安装，不重载或重启活动宿主及 MCP；实际结果另记。

BC 现任唯一执行者 local/01a23cbb-2a04-77d0-9dcf-462b5984add0，接替已停写并释放租约的 local/01a23804-e344-78a2-a654-eab48b7e85df；自身 gpt-6.1-terra/high 实核 match/continue，旧聊天已结束并归档。完成 BC6 后统一交总控复审，复审前不发行安装。

BC-R1（返修计数 1，待总控复审）：总控发现既有摘录样式不识别物理 `kind=group`，会使同源其他块及组自身的引用编译失败；样式文件逐字节保护也使单纯升级样式不能兼容既有项目。新整组块沿用旧样式认识的 `kind=paragraph` 物理标记，逻辑 `group` 留在原块登记，审核项继续使用原范围和编号；块查找、恢复关联、MCP 上下文和摘录入口按登记核对，未更改样式或覆盖作者文件。

BC-R1-red 以原版支持文件真实编译，邻段及整组引用分别 exit 1，均为 Damaged block marker；BC-R1-existing 在同一虚构项目先编译已有邻段引用、加入组标记后不改引用再编译、单独编译组引用，三次 exit 0，PDF 提取核邻段无组内容、组含两项且无邻段。BC-R1-check1 九项 exit 0，含组审核、摘录、回复与实际 PDF；check2 两项 exit 0，覆盖组重新关联及作者改过的支持文件拒绝覆盖。隔离真实 stdio mcp1 覆盖组预览/登记、三方案、同 ID 返修；mcp2 使用 ui1 原选区和块实际提交方案并同 ID 返修，均 exit 0。

BC-R1-ui1 在私有 Stable 实际选择整组、预览并确认旧兼容标记；选区由 fixture 的 VS Code selection API 设置，非鼠标拖选。三张图已逐张实看，host/observer exit 0，默认桌面 HWND 前中后一致，私有桌面关闭。完整结果、原失败与日志保留在 D:/latex-writing-checks/review-pdf-insertion-20261201/BC-R1-*；未触及真实论文或运行性能测试。

BC6 同步前首次 fetch 因 TLS unexpected EOF exit 1，未提交或推送；总控随后实核远端恢复，重新 fetch exit 0，HEAD、origin/master 和 FETCH_HEAD 均为 90131e9daad83d29806eb070bdcd3823976e5120，继续原功能批同步。

BC6：正文默认单段，完整标准列表可整组，作者可明确选定连续正文或列表为固定组；整组共享一个编号和 A/B/C，保留分点批注、依赖及原编号返修，支持手改和整体决定。界面及问题页显示整组；独立公式、图表和相邻无关内容不自动合并。检查中发现仅因候选为列表可能把原本多段自动并组，现要求原文自身为完整列表、单审核单元或作者明确选组；保留关联回复原有范围。

BC6-check10 七项和 check11 列表插入实际 PDF 各 exit 0，覆盖组范围、相邻正文、完整列表、原编号返修及批注/依赖保留、旧单段限制和回复 PDF；node3 inline 22 项及 workbench 78 项 exit 0。check2、check5、check6 的三张 PDF 截图已实看。BC6-mcp7 使用最终代码经隔离真实 stdio 完成角色读写、组块预览/写入、三方案、回读和同编号返修，exit 0。

BC6-ui7 私有 Stable 中实际显示组、手改 B、选中分点文字批注并整体接收；BC6-mcp4 从同一虚构项目回读接收、源码和指南，exit 0。BC6-ui13 实际选择整组类型、检查并确认范围预览，三张图逐张实看；选区由测试 fixture 使用 VS Code selection API 设置，不是鼠标拖选。BC6-mcp5 使用该项目和原始选区/块经真实隔离 stdio 登记角色、提交 A/B/C 并回读范围和 ID，源码不变，exit 0；它先于最后的范围边界修正，最终代码的组方案链由 mcp7 复核。两个 UI 的 host/observer 均 exit 0，默认桌面前台 HWND 前中后相同且私有桌面关闭。整体拒绝由定向测试覆盖，本轮未实界面点击拒绝。

真实失败保留：check3 误以 LF 断言 CRLF；check7 新断言未按实际 CRLF 取原文，exit 1，check10 按实际源码通过。ui1/ui3/ui4 暴露组标签漏传后修复，ui4 默认桌面 HWND 前后变化原因未知；ui2 缺夹具，ui5 观察器误关编辑框，ui6 误期望整行，ui8 选区不完整，ui9 选择器不匹配，ui10/11 事务落盘前检查，ui12 同一文件事件重复触发导致并发操作提示；ui13 防重后通过。全部原日志及截图保留于 D:/latex-writing-checks/review-pdf-insertion-20261201/BC6-*；未运行性能测试。

BC6 修前基线：BC6-baseline 用虚构项目真实隔离 stdio 预览，连续两段和完整 enumerate 均返回“修订范围过大”，同列表内两条裸 item 的范围预览通过；并未据此推定可安全整组接收。BC6-baseline-pdf 用独立虚构问题关联的完整回复生成真实 PDF，紧凑 enumerate 的两项实际显示编号 1、2；未变化的开头 Thank you 在比较块外，列表单独标为 Environment。进程 exit 0，原始请求、返回、PDF 和文本均保留。该结果只说明此夹具的实际呈现，不概括所有列表。

BC5：批量接收调用结果不明时保留当时的项目、状态文件、批次、编号、版本和方案，在审核页可只读核对。只有同批次的准确版本和方案已记录接收时显示该版本及方案已接收；相同版本仍待审单独显示，换批、版本或方案不同、旧事实不足及未完成事务显示证据不足。核对不重发决定；记录仅保留在当前宿主内，重启后无法核对旧请求。BC5-check3 的 inline 定向 7 项、workbench 78 项 exit 0，含身份、已精简事实、旧版本及跨项目检查；未跑性能测试。

BC5-ui1 独立 Stable 私有桌面中，测试侧在真实 decide-batch 成功后模拟结果连接中断，作者点击核对，界面实际显示 7(B)、8(A) 各自准确版本已接收；日志核该决定只调用一次，核对读取 status。host/observer exit 0、Default HWND 前中后相同、私有桌面关闭，两张截图已逐张实看。BC5-mcp1 以同一项目真实隔离 stdio 读回两项已接收及实际源文本，exit 0；FakeHost、专属根和私有端点，翻译关闭并拦截。创建页面辅助编辑命令首次因 PowerShell 引号产生 Python SyntaxError，改用明确 UTF-8 脚本后成功，未写入产品；保留实际结果。

BC4：仅对当前同文件同物理插入点的有效候选提供组内上下移动，保留其他所选项和方案；预览按选定顺序拼接实际方案文本，不额外加分隔符，实际接收仍核对来源。BC4-check1 的 inline 定向 31 项、workbench 77 项 exit 0，BC4-python1 两项固定槽及同点反序回归 exit 0；未运行性能测试。

BC4-ui2 独立 Stable 虚构项目实际选择同槽 7(B)、8(A) 和无关 3(A)，上移后顺序为 8、3、7，预览为 Second A 后 First B 的真实 CRLF 文本；实际批量接收后源码包含完全相同的文本及顺序，方案与无关项正确。host/observer exit 0、Default HWND 前中后相同、私有桌面关闭，截图已逐张实看；FakeHost、专属根、私有端点，翻译关闭并拦截。BC4-mcp1 真实隔离 stdio 读回 7、8 已接收并核真实源码顺序，exit 0。UI1 观察器误以 LF 期望实际 CRLF 预览而 exit 1；保留原结果，UI2 按实际源换行核对通过。

BC3：批量预检保留实际逐项原因和重叠配对，在目录直接定位或移除，其他选择及方案不变；可选展开预览按文件列方案、未暂留批注影响及已关联 PDF，未增加强制确认。预检失败不自动接收任何子集。BC3-check2 的 inline 定向 31 项和 workbench 76 项 exit 0；BC3-python1 两项过期预检及原子性回归 exit 0，均无性能及清理。check1 原测试仍按旧通用错误文案断言导致 workbench exit 1，更新为逐项结构断言后通过。

BC3-ui3 独立 Stable 私有桌面虚构项目制造 2/7 同一范围重叠，实际预览 2(B)、7(A)、批注及 PDF 关联；实际后端返回两项重叠并保持均未决定，界面逐项显示配对，移除 7 后由作者再次点击接收 2(B)，7 保持返修且其批注保留。host/observer exit 0、Default HWND 前中后相同、私有桌面关闭，截图逐张实看。BC3-mcp2 用同项目真实隔离 stdio 读回 2 已接收、7 返修与原文冲突及其保留批注，exit 0。FakeHost、专属根和私有端点，翻译关闭并拦截。UI1 观察器误以为已有批注项状态为 pending 而非 rework，exit 1；UI2 预览位于模态目录外不可操作，虽观察器通过但未作为最终验收，现已移入目录并用 UI3 重验；mcp1 误以为未接收的 7 号批注也被精简而断言失败，真实返回保留，mcp2 按正确契约通过。原结果均保留。

BC2：单项及批量决定落盘后，卡片重读或跳转失败不阻断已关联 PDF 更新；审核页提供只读重载和对刚才决定中明确关联 PDF 的更新入口，保留项目、批次及草稿保护。固定五分钟队列显示文件数、预计时间、同步中及争锁等待，不改变窗口机制。BC2-check3 的 inline 定向 31 项、workbench 75 项 exit 0；覆盖单项、双文档批量提交后读失败仍更新、重读不重放决定、草稿保护以及可控时钟下窗口、文件去重、同步中和争锁状态。未跑性能测试。

BC2-ui2 独立 Stable 虚构项目用测试侧注入已保存决定后的卡片读取错误，实际接收 2 一次后自动更新已关联 PDF；点击更新受影响 PDF 又成功更新，点击重新读取进入待审 1，未重放决定。真实编辑器保存后可见一文件及原固定窗口预计时间，窗口到期前无 sync-saved；该修改触发原文待核对提示，未声称完成迁移。host/observer exit 0、Default HWND 前中后相同、私有桌面关闭，截图逐张实看；翻译关闭并拦截，FakeHost、专属根和私有端点。BC2-mcp1 对同一项目以实际隔离 stdio 读回 2 已接收 exit 0。五分钟完整到期行为复用 BA-ui6 与既有定向测试，不重复等待。BC2-ui1 前两项恢复动作实际完成，但切回审核页后观察器继续使用失效 webview frame，observer exit 1，私有桌面已关闭，原记录保留。

BC1：目录和问题页全选一次保存及刷新，保留已选方案、顺序和资格；成功接收写入后在状态栏合并计数，可展开查看编号、方案及文件，失败与待处理错误仍独立呈现。BC1-check1 的 29 项 inline 定向和 74 项 workbench 检查 exit 0，包含两种全选一次更新、显式方案、排除不可选项、真实提交前错误和连续接收汇总；未跑性能测试。

BC1-ui3 独立 Stable 私有桌面实际目录全选 6 项且保留 2(B)，随后批量接收 2(A)、6(A)，再单项接收 3(A)，状态栏显示 3 项并展开对应文件和方案；实际两份关联 PDF 更新、host/observer exit 0，Default 前中后 HWND 一致，私有桌面关闭，截图已逐张实看。BC1-mcp1 用 UI3 项目实际隔离 stdio initialize、tools/list、read_context、read_feedback 读回已接收状态 exit 0。业务 Python 使用 FakeHost、专属根与非默认端点，翻译关闭并拦截。UI1 观察器误期望五项而实际六项、UI2 选择器匹配隐藏问题视图而失败，均 observer exit 1；独立桌面已关闭，原记录保留。问题页全选由定向客户端测试覆盖，本轮实界面未操作该入口。

0.9.97 发行预核：输出目录、本地及远端标签不存在，远端 master 同功能冻结源码 5344a59b7fdb23e6e675210a70b38024ec4c1be8；Release 查询 HTTP 404、exit 1。BB-delivery-checks 版本与运行资源闭包、隔离真实 stdio 和七项发行工具检查均 exit 0。复用已通过功能与界面验收，按授权准备一次构建和同包安装，不重载活动宿主。

BB 接收流程修复：区分决定提交前失败与提交后刷新或导航失败，后者保留原因并提示已保存、不要重复；接收前说明只有暂留批注保留。目录和问题视图按同一资格筛选批量选择，允许逐项移除失效选择，跨入口按项目、批次、项和版本清除已决定项；空选择有明确提示。批量接收按各关联文档更新审核 PDF。修复实际发现的旧单项打开与新多选准备之间的显示竞态；五分钟同步机制未改。

BB-fix-check8：inline 定向 28 项、workbench 73 项 exit 0，排除性能测试；覆盖提交前错误、提交后刷新及导航错误、资格、跨入口选择和两份 PDF 调度。check7 因测试预期文案与实际文案不符 exit 1，修正断言后 check8 通过；check3 夹具状态未设置、check4 误要求独立 PDF 按固定顺序运行，均 exit 1，修正后通过；另一次单独运行未设置 LOCAL_LATEX_TEST_ROOT 失败，均保留。

BB-fix-ui8：独立 Stable 私有桌面真实界面从目录选择 2(B)、6(A)，底部入口实际批量接收 2(A)、6(A)，另一入口对应选择清空；随后在目录接收余项 3 并进入 4。两份虚构 TeX 分别关联真实审核 PDF，批量后分别以各自项目、项和版本更新，两次构建 exit 0；后续第 3 项另一次更新 exit 0。已实看截图，host/observer 均 exit 0，Default 前中后 HWND 相同，私有桌面已关闭。翻译关闭并由测试侧阻断，业务 Python 使用 FakeHost、专属根及非默认私有端点。BB-fix-mcp1 对同一 UI 虚构项目使用真实隔离 stdio initialize、tools/list、read_context、read_feedback，读回 2、3、6 已接收及未暂留批注已精简，server exit 0。BB-fix-held1 对另一个虚构副本实际写入并暂留批注、接收，再以真实 stdio read_feedback 读回保留的暂留批注，未暂留项已精简，进程均 exit 0。

BB-fix-ui1、ui2 分别因虚构准备范围和相对路径错误 exit 1；ui3、ui4、ui5 暴露旧单项打开与多选准备竞态，observer exit 1，修复后 ui7、ui8 通过。ui6 实际只选中第 6 项，观察器误期望两项而 exit 1；单项接收及一份 PDF 更新实际成功。均保留原始结果，未改签。证据位于 D:/latex-writing-checks/review-pdf-insertion-20261201/BB-fix-*。

0.9.96 发行预核：输出目录、本地及远端标签不存在，远端 master 同功能冻结源码 f71048b63064d728396394dfa7b59701ee2a6c56；Release 查询 HTTP 404、exit 1。BA-delivery-checks 版本和运行资源闭包、隔离真实 stdio、七项发行工具检查均 exit 0。复用已通过功能与界面验收，按授权准备一次构建和同包安装，不重载活动宿主。

BA 五分钟合并同步：首次需要同步的已保存变更启动固定 300000 ms 窗口，窗口内合并文件，手工决定和只读刷新即时进行；到期按已保存版本同步，锁争用接续，后续窗口、项目和批次不串写。只读刷新不阻塞独立决定；同项随后已完成决定时取消旧显示请求，其余陈旧写入及真实错误仍显示。BA-check6 对受影响 inline 定向 33 项及 workbench 71 项检查均 exit 0；覆盖窗口边界、多文件、第二窗口、争锁、切换、手工操作、PDF 失效及显示竞态。单独试跑新增测试时未设置 LOCAL_LATEX_TEST_ROOT 导致 exit 1，随后在 check6 正确设置通过。

BA-ui6 独立 Stable 私有桌面真实快速接收 2、3 和批量接收 4、5，连续两次保存第 1 项正文；五分钟到期后一次实际 sync-saved changed=true，第 1 项保持待审并合并最新内容。界面未出现旧显示误提示，host/observer exit 0，Default 前中后前景相同且私有桌面关闭；截图逐张查看。BA-mcp4 用该虚构项目实际隔离 stdio initialize、tools/list、read_context、read_candidate_version exit 0，读回最新正文及方案，状态与源文件读前后相同。业务 Python 使用 FakeHost、专属项目、私有端点，翻译关闭并阻断。ui6 之后仅补充源文件排队读取失败的可见报错并有定向测试；BA-ui7 使用该最终源码，但运行中 OpenInputDesktop 返回错误 5，随后观察器首次交互超时、外层 exit 1，最终源码实界面复测未完成，原因未知，私有宿主与观察器均已退出。

BA-ui2 曾在快速连续点击时出现已完成接收的旧显示误提示，现已修复；其 Default 前景前后变化，原因未知。BA-ui4 因界面选择器执行早于列表就绪失败；BA-ui5 host/observer exit 0，但 Default 前景前后变化导致外层 exit 1，原因未知。原始证据保存在 D:/latex-writing-checks/review-pdf-insertion-20261201/BA-*。BA-check1 误运行完整 inline 测试，其中含既有 100 项性能测试，99 项 exit 0；违反本轮不运行性能测试约束，已向用户及总控披露，未更改测试阈值。

总控逐文件核实 ui6 与最终源码正常路径一致、最终定向回归及 MCP 结果后，批准复用 ui6 并通过 BA 功能复审；按授权准备下一正式版本。

0.9.95 发行预核：目标目录、本地及远端标签均不存在，远端 master 同功能冻结源码 ca186d05dbf760ca626922349124a16fd2dca0c5；Release 查询 HTTP 404、exit 1。AZ-delivery-checks 的版本及运行资源闭包、隔离真实 stdio 和七项发行工具检查均 exit 0。沿用已通过的功能和界面验收，按授权准备一次构建与同包安装，不重载活动宿主。

AZ 最终界面复核：AZ-final-ui1 独立 Stable 真实界面两次保存并释放独立进程写锁后，无进一步操作，真实 sync-saved changed=true；审核列表自行从“原文位置待核对”恢复为“待审”，显示最新正文与候选装饰。三张截图逐张实看，host、observer、holder 均 exit 0，Default 前景未变且私有桌面关闭。功能冻结源码 ca186d05dbf760ca626922349124a16fd2dca0c5，按授权准备 0.9.95 发行。

AZ-R1 返修 1：写锁 acquire 仅将 Windows EACCES、POSIX EACCES/EAGAIN 识别为争用，EBADF/EIO 等原样上报；手工写入仍立即返回。锁等待期间按已处理的源文件版本避免重复使正式 PDF 失效，真实新保存仍使旧 PDF 失效。AZ-R1-check1 的 15 项 Node 和 3 项 Python 定向回归 exit 0；check2 针对 EBADF/EIO 和真实竞争分类补测 exit 0。首次单独 Python 命令因未设置源码 PYTHONPATH 而导入失败 exit 1，随后在 check1 修正；实际 Windows 争锁及非争锁路径均保留。

AZ-R1-ui1 在独立 Stable 私有桌面真实编辑并连续保存固定块内不重叠内容，真实跨进程锁使首次 sync-saved exit 2，解锁后无操作即重试 exit 0，changed=true、无冲突，原文及两个方案均保留第二次保存，审核项仍待审且仅增加一个 generation。holder、host、observer exit 0，Default 前景不变、私有桌面关闭；三截图逐张实看。AZ-R1-mcp2 真实隔离 stdio 读取新版本和审核项 exit 0，验证 source_match、待审状态及方案，读前后文件未变化。AZ-R1-mcp1 曾误以为压缩后的版本列表同时保留旧版本，实际旧版本按既有策略精简，准备阶段断言 exit 1，保留记录。翻译关闭并拦截，Python 使用 FakeHost 和私有端点。原 AZ-ui3 边界冲突用例仍保留。证据位于 D:/latex-writing-checks/review-pdf-insertion-20261201/AZ-R1-*。

AZ 自动同步争锁返修：保存事件遇到既有写锁时保留待同步文件，在释放 UI 忙状态后重新读取当前审核状态和已保存正文再试；合并等待期间的新保存，切换项目或批次时不重放旧请求，其他错误仍显示。未改变手工写入的争锁语义。AZ-red1 定向测试在修前因没有自动重试 exit 1；AZ-red2 用独立 Python 进程真实持锁，sync-saved exit 2，返回原始争锁信息。AZ-check1 的 12 项受影响定向检查 exit 0，覆盖无新事件、二次保存、项目/批次切换、脏缓冲和非锁错误。AZ-error1 用锁路径为目录构造真实权限错误，CLI exit 2、测试 exit 0，错误未误判为争锁；Windows msvcrt 的争锁本身也表现为 errno 13，原有锁实现未改动。

AZ-ui3 在独立 Stable 私有桌面通过真实界面连续两次保存虚构正文，独立进程持有相同写锁，实际 sync-saved 首次 exit 2；释放后无需再保存或点击，实际调用 exit 0，保留最新正文并对边界变化返回“需人工核对”，未修改审核决定。host/observer exit 0，Default 前景未变、私有桌面关闭，截图已逐张查看；首次两次验收 AZ-ui1、AZ-ui2 因隐藏桌面快捷键未触发保存，observer exit 1，原记录保留；ui3 用菜单并以 Enter 激活保存。AZ-mcp2 对同项目真实隔离 stdio initialize、tools/list、read_context 按审核项及文件读取 exit 0，确认原版本保留、source_match 为 false、人工核对提示及最新正文；前后状态和正文无额外修改。AZ-mcp1 首次误断言按 ID 读取会包含整段最新正文而 exit 1，原响应保留。业务 Python 使用 FakeHost、专属虚构项目和非默认端点，翻译关闭并拦截。证据根 D:/latex-writing-checks/review-pdf-insertion-20261201/AZ-*。

AY 修复最终复审通过，冻结源码 b632a7baa4e165d12eca826edaa861de345fc7c8。0.9.94 发行预核：目标输出、本地与远端标签均不存在，远端 master 同冻结源码；Release 查询 HTTP 404、exit 1。AY-delivery-checks 的版本与运行资源闭包、隔离真实 stdio 和七项发行工具检查均 exit 0。按授权准备一次构建和同包安装，保留既有真实失败，不重载或重启。

AY 审核页返修：旧版已接收回复可能合法精简到无版本、无保留事实；读取候选时明确报告需要核对，问题阶段转为回复待更新，其他待审项仍可打开。已有 accepted_fact 继续按原锚点与原文核验，不猜测位置、不改变决定。AY-red1 对虚构旧记录实际执行 cards --reuse-diffs，原始 IndexError 及完整尾栈保留；AY-check1 首次因测试夹具未登记正文例外而 exit 1，修正夹具后 AY-check2 四项相关回归 exit 0。

AY-ui1 使用隔离 Stable 1.149.0 和虚构项目实际打开审核页，实看待审方案及 Q3 准备更新回复；host/observer exit 0、Default 前景不变且私有桌面关闭。AY-cards1 真实 cards --reuse-diffs exit 0，核待审卡及需核对状态，正文和审核状态与打开前副本逐字节相同。AY-mcp1 实际隔离 stdio initialize、tools/list、read_context、list_review_questions、read_review_question 均 exit 0，旧回复仍为已接收且标记已精简；状态和正文未改变。业务子进程使用 FakeHost、专属虚构项目及私有端点，翻译关闭并阻断。证据位于 D:/latex-writing-checks/review-pdf-insertion-20261201/AY-*；未触真实论文或活动宿主。

AX 五批及 R1 最终复审通过。Stable 更新进程自然退出后，独立副本核签有效、版本 1.149.0、commit fd90a6deb021003d28f232fd2199a70348aa3d28。AX-stable-ui1–5 在私有桌面分别核问题交接、资料草稿、章节、证据选区和文献快照；host/observer 均 exit 0，Default 前景不变且桌面关闭。ui1、ui3、ui4 的实际附件原样送隔离 stdio，分别读回 Q7、Grouped 和 CSV 42；ui2 的原资料经实际 stdio 回读内容与 revision 未变。四次 MCP exit 0、FakeHost 与非默认端点证明保留；ui5 实际编译四次 exit 0 并核过期 Bib、缺失依赖及有效零条。截图和日志位于 D:/latex-writing-checks/review-pdf-insertion-20261201/AX-stable-*。最初误查默认安装路径不存在，实际 Stable 位于 C:/Software/apps/Microsoft VS Code。

AX 发行预核：0.9.93 输出目录、本地及远端标签均不存在，远端 master 同功能冻结源码 30eade00444c120c22123622d72bf3336283f6a5；Release 查询 HTTP 404、exit 1。AX-delivery-checks 的版本与运行资源闭包、实际隔离 stdio 目录及七项发行工具定向检查均 exit 0；检查使用 FakeHost 和私有端点，不运行会删除夹具的下载测试。按授权准备版本源码和一次构建；不改签 AX-B1-check1 虚构缓存误删及历史失败，不重载或重启。

AX-R1 返修 1：已支持宏定义与明确 let 别名内的字面结束命令不再执行终止语义；真实 endinput 及文档结束仍生效，保留宏和引用查询。AX-R1-red1 真实隔离 stdio 修前分别返回缺失的 wanted 和提前结束的章节选区，外层 exit 1、服务 exit 0。AX-R1-mcp1 修后真实 stdio 找到 wanted，章节选区包含定义后文字且止于真正文档结束，exit 0；AX-R1-check1 六项定向回归 exit 0，覆盖 let、单记号替换体、真实终止及既有调用。请求、响应、FakeHost 和专属端点证明保留在 D:/latex-writing-checks/review-pdf-insertion-20261201/AX-R1-*。Stable 更新自然完成后仍需独立宿主复核。

AX-B5 已普通提交、推送、fetch，源码提交 `787e91aa9fff6d18c948e2aff3aab245919dac0d`，与 origin/master 一致。

AX-B5：关闭未保存的个人要求或论文背景编辑器时，保留含类别、启用状态、来源和范围等字段的可编辑草稿，不自动写回资料；尚无 MCP 版本报告时提示等待首次请求，不提供重启动作，真实版本不匹配仍按连接方向提示。AX-B5-check1 两项资料编辑器测试 exit 0；check2 的版本测试因断言误把“不要求重启”当作重启建议而 exit 1，修正断言后 check3 真实 MCP 进程测试 exit 0。

AX-B5-ui2 与 ui5 在独立 Insiders 私有桌面真实修改新建及已有个人要求和论文背景并关闭，草稿显示修改后的结构字段；ui5 原始已保存条目经 AX-B5-mcp2 真实隔离 stdio 读回，内容与 revision 均未变。ui2 的新建草稿经 AX-B5-mcp1 读回确认未自动保存。AX-B5-ui4 在真实界面检查首次请求前状态，随后向独立实际 MCP 进程发送 initialize、tools/list 和 read_personal_prompts，再检查到匹配版本；host、observer、MCP 均 exit 0。界面宿主与观察器均 exit 0，Default 前景不变，私有桌面关闭；翻译关闭并阻断，业务 Python 证明 FakeHost、专属项目和非默认端点。ui1 因关闭按钮选择器错误失败；ui3 因测试观察器重复发送请求失败；真实日志保留。全部证据位于 D:/latex-writing-checks/review-pdf-insertion-20261201/AX-B5-*。

AX-B4 已普通提交、推送、fetch，源码提交 `9ebbdcfc1d9b00963e74dd0397b90024fe7ec9b3`，与 origin/master 一致。

AX-B4：引用检查在调用 checkcites 前核对明确 Bib 来源，包括零条结果；编译记录中的本地依赖缺失时提示重新编译。注释和行内逐字示例的环境开头仅在格式器输入中遮蔽，原文逐行保留，活动逐字区仍受保护；旧状态块前紧邻范围的显示和手动修复按半开区间定位。AX-B4-check4 六项受影响 Node 检查 exit 0，包括实际 tex-fmt 和源码行内容；check2、check3 真实 exit 1，揭示格式器自身也把注释和行内逐字示例当作环境，修正后通过。AX-B4-mcp1 实际隔离 stdio 原样复用 B3 界面证据附件，exit 0，FakeHost 与私有端点证据保留。

AX-B4-ui5 独立 Insiders 实际文献入口分别显示过期 Bib、缺失本地章节、有效快照零条；有效夹具经 pdflatex／bibtex／pdflatex／pdflatex 实际编译各 exit 0，checkcites 真实调用，缺失章节预造而未删除。AX-B4-ui9 真实编辑器选中状态块前完整一行及换行，点击修复并执行真实隔离后端；回读 inspect 确认源位置 41–60 的原文，结束恰为状态块起点。两次 host／observer exit 0，Default 前景不变、私有桌面关闭，翻译关闭并阻断。ui1 因未关闭测试宿主自动编译改变夹具而失败；ui2／ui3 因文件切换后快捷键焦点错误失败；ui6 因 Windows 夹具换行错误失败；ui7 未完成初始化后关闭；ui8 切换工作台后观察器的旧 CDP 会话失效，均保留，不改签。证据在 D:/latex-writing-checks/review-pdf-insertion-20261201/AX-B4-*；Stable 更新进程仍在，独立 Stable 复核待自然完成。

AX-B3 已普通提交、推送、fetch，源码提交 `45d2890acb2cb5ce0d58fb827ea9b150ec5715ca`，与 origin/master 一致。

AX-B3：文件角色扫描先识别真实注释和逐字区，不再让注释中的示例环境遮住活动 input；普通文本仅提及审核标记时可读取所选证据，真正状态块仍受保护。显式宏定义支持单记号替换体，忽略活动 endinput 后内容，标签键按行尾注释的 TeX 字面结果匹配。AX-B3-check1 的 11 项相关 Python 回归 exit 0；AX-B3-mcp1 真实隔离 stdio 核文件角色、单记号宏、endinput、注释标签和证据范围，exit 0。AX-B3-ui1 在独立 Insiders 实际选中普通 CSV 中的 42 并预览证据清单，附件原样交 AX-B3-mcp2 读回 42，host／observer／MCP exit 0，Default 前景不变、私有桌面关闭。业务子进程证明专属项目、FakeHost 及非默认端点，翻译关闭并拦截；证据见 D:/latex-writing-checks/review-pdf-insertion-20261201/AX-B3-*。

AX-B2 已普通提交、推送、fetch，源码提交 `40210f208ea525bd12e99f7b6883c8bf44dbb119`，与 origin/master 一致。

AX-B2：章节扫描支持局部分组，跳过已支持的宏定义体和 let 别名以及 comment 环境；最终章节止于活动文档结束。章节目录按带旧状态的物理源计算行号，选择器仍使用排除状态的原有读取基准。标签及宏定义命中偏移按物理源返回，正文上下文不暴露审核状态；引用使用排除 comment 环境。AX-B2-check4 八项受影响 Python 回归 exit 0；check1 因过早排除 document 结束后的现有目录用法而失败，恢复兼容后通过。AX-B2-ui1 在独立 Insiders 中实际选择带内嵌状态的第 13 行分组章节并确认，host／observer exit 0，Default 前景不变、私有桌面关闭；附件原样输入 AX-B2-mcp9 的真实隔离 stdio，读回所选章节。AX-B2-mcp8 覆盖目录、最终章节范围、物理标签切片和 comment 引用排除，exit 0。mcp1 使用无效内嵌状态失败，mcp2 测试驱动缺导入失败，mcp3 的测试基准未考虑 Windows 换行导致断言失败，均保留，修正夹具后通过。翻译关闭并拦截，业务 Python 使用 FakeHost、专属根及非默认端点，日志与截图在 D:/latex-writing-checks/review-pdf-insertion-20261201/AX-B2-*。

AX-B1 已普通提交、推送、fetch，源码提交 `3417e97a01c8e6180eb329ddf42e63b5861ebf39`，与 origin/master 一致。

AX-B1：单选回复信导出可读取未选正文中的指定固定块，仍只输出勾选文件并核源版本；排除逐字环境内的批注示例，区分 input 与 includegraphics／includeonly；旧问题悬停限定关联范围，选区锚点保留完整 Unicode 字符，回复确认显示实际问题与阶段。AX-B1-check2 的 Node 两组 exit 0；Python 首次因夹具批注与选区不相邻而断言失败 exit 1，修正夹具后 check3 三项 exit 0。AX-B1-mcp1 真实隔离 stdio 核角色识别及逐字环境，exit 0。

AX-B1-ui4 在微软官方 Insiders 1.150.0-insider 独立程序及私有桌面中仅勾选回复信和样式，实际导出两文件、展开固定块且不含正文文件及块外私有文字；AX-B1-ui6 真实鼠标选中 SELECTED，确认框两侧 emoji 完整，旧式 Q1 悬停显示原问题、相邻 Reviewer 2 不显示 Q1；实际附件原样交 AX-B1-mcp2 的 stdio read_context，选区正确。AX-B1-ui7 真实选择 Q7，确认框显示 Q7、可撰写回复及原文，附件原样交 AX-B1-mcp3 的 read_context 和 read_review_question，均 exit 0；该 UI 的文件角色读取使用明确的虚构角色夹具，角色实际读取另由 mcp1 覆盖。上述三个 UI host／observer exit 0，Default HWND 前中后一致、私有桌面关闭；翻译关闭且测试侧阻断，实际业务 Python 使用专属项目、FakeHost 及私有端点。Insiders ZIP 的 SHA256 与微软更新 API 一致、程序签名有效；版本及原始证据见 AX-insiders1 与 AX-B1-*。

保留失败：AX-B1-ui1 因 Stable 更新程序占用未启动；ui2 误点编辑器关闭选择器、ui3 确认按钮选择器错误，均 exit 1，ui4 正确重做。ui5 缺隔离 LaTeX Workshop 依赖未激活，停止专属宿主后 exit 1，ui6 补齐隔离副本。AX-B1-check1 误运行完整备份测试，实际在虚构夹具 checkpoint-success-DYeVAn 删除无引用缓存，违反本轮禁止删除约束；Node exit 1，其中 PDF 用例缺 LOCAL_LATEX_TEXBIN，Python exit 0。日志和剩余夹具保留，不再运行含删除操作的用例。Stable 独立复核待更新自然完成后执行。

AW 交付完成。0.9.92 从 `0f2287eea0937067469bd50373511ff45f9a84f0` 正式构建一次，退出码 0。总控独立核对远端附注标签 `c05435883a15ecb280f075314505102f32e1d8dc` 及其源码指向，正式发布的 VSIX、源码 ZIP 和 SHA256SUMS.txt 均与本地 SHA256 匹配。同一 VSIX 安装退出码 0，实际 manifest 和扩展登记为 0.9.92、source=vsix、pinned=true。安装日志保留 DEP0169 警告。完整记录在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AW-delivery-*`。本轮未重载或重启，活动扩展宿主与 MCP 的加载版本未知。

AW 最终复审通过，返修 2；功能冻结于 8871d9b2c9073ad13f9cdce6245c3002ddc7494c。0.9.92 发行预核本地输出和本地／远端标签均不存在，远端 master 同冻结源码，Release 查询真实 HTTP 404、exit 1；日志位于 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-delivery-preflight。按授权准备唯一版本源码及一次构建，不重载或重启。

AW-R2 返修 2：引用使用位置的阅读上下文排除完整内嵌审核状态，仅截去状态块与上下文交集，保留邻近正常源文；物理行号、起止及原文件命令切片不变。AW-R2-red1 在真实内嵌状态夹具重现 context 泄露，exit 1；AW-R2-check1 两项受影响回归 exit 0。AW-R2-mcp1 对合法内嵌状态及可辨识虚构会话数据执行真实隔离 stdio 的文献键和标签查询，两者上下文不含状态标记或会话数据，包含邻近正常文字，原文件位置和命令切片均正确，服务及外层 exit 0。业务 Python 自证 FakeHost、专属项目与非默认私有端点；命令、请求、响应、原失败及日志在 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-R2-*。其余 AW-R1 验证复用；不发行、安装或重启。

AW-R1 首轮复审返修 1：问题范围显式标明问题身份，复用原文定位并排除生成的 CODEX-QUESTION 链接，普通选区和作者普通注释仍按原方式读取；不请求批注时不返回履行映射及关联，兼容已知反馈回执。核心协议按旧附件与旧服务区分动作；引用使用返回原文件行号及 Unicode 偏移，识别逗号后的 TeX 行尾注释；文件角色契约明确 owner→previous_owner、files→previous_files。

AW-R1-red1 三项定向用例真实 exit 1，分别重现回执双删、带注释多键漏查及问题引用重复；AW-R1-check1 四项通过、一项因 Windows 夹具换行比较错误真实 exit 1，修正后 check2 五项 exit 0，check3 补核作者普通注释及普通选区 exit 0。AW-R1-regression1 受影响非性能 Node 179 项和 Python 9 项均 exit 0；既有未受影响的五批验证复用，不将历史失败改签。

AW-R1-ui1 在私有桌面选择虚构 Q5 并实际准备回复，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-f3e93501c32743f988954aa9562730e6.png 已实看；host/observer/outer exit 0，Default HWND 前中后一致，桌面关闭，翻译 false 且三类翻译启动测试侧阻断。AW-R1-mcp1 真实隔离 stdio 原样执行界面附件首次 read_context 与 read_review_question，二者定位同一问题原文，核 get_instructions、旧附件/旧服务两个版本分支、多键及状态后原文件切片，按公开映射完成首次与已有角色登记的写入回读，exit 0。AW-R1-feedback3 隔离 stdio 用真实返修生成一条履行映射，普通读取保留、禁批注读取隐藏，组合有效回执成功，再精确读取另一条批注，exit 0。feedback1 因复制夹具未登记角色 exit 1，feedback2 因候选未改内容 exit 1；均保留，按虚构夹具确认角色及实际修改后 feedback3 通过。业务 Python 子进程自身证明 FakeHost、专属项目和非默认端点；全部命令、环境、请求、响应及真实退出码在 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-R1-*。未访问真实稿、默认管道或实网 AI；不发行安装、不重启。

AW 现任执行者 local/01a23804-e344-78a2-a654-eab48b7e85df，接替 local/01a23687-8c0d-7153-a2f5-5a4e1df136e4；模型 gpt-6.1-terra/high 已实核，旧执行者停写并释放租约。五批冻结后交总控复审，复审前不发行安装。

AW-B5 实施：个人提示词 MCP 可在无项目时读取和按档案身份、revision 更新；传入项目仍核登记。文件角色写入公开完整结构及作者确认和基准字段，沿用原角色保存与冲突检查。AW-B5-check1 受影响 Node 两组、Python 个人提示词、文件角色和 stdio 目录三项均 exit 0。

AW-B5-ui1 在无项目私有桌面真实保存虚构个人提示词，实看截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-46e0698bc77842529abe0277e3e63114.png；host/observer exit 0，Default HWND 前中后相同，私有桌面关闭。AW-B5-mcp1 使用同一隔离 profile 的真实 stdio initialize、tools/list、tools/call，无项目读回 UI 保存原文并按返回身份与 revision 写入，再带注册项目读回；原样调用 AW-B4-ui2 实际附件 read_context 并核引用结果，按作者明确选择的虚构 main.tex 读写角色并确认源码不变。服务及外层均 exit 0，业务进程自身 FakeHost、两个精确虚构项目和非默认私有端点证明及请求响应在 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-B5-mcp1；UI 证明与日志在 AW-B5-ui1。未访问真实论文、默认管道或实网 AI。

AW-B4 功能批 ec0e9f73a86f23b24679111e97661a2ac3638454 普通 push、fetch 均 exit 0，HEAD 与 origin/master 一致。

AW-B4 实施：任务向导按作者选中文字、引用类型和显式来源交接定义；新增指定 TeX 文件中的文献键／标签使用位置查询，识别常用多键命令并排除注释和逐字环境。审核方案显示其事实证据入口，打开前核原文件、版本和精确选区；登记问题块的普通行可显示原始问题，共享回复保留多个真实关联。AW-B4-check2 受影响非性能 Node 组和两项 Python 回归 exit 0；check1 同组亦 exit 0。此前执行中的测试语法错误和 UI 夹具问题原样保留。

AW-B4-ui2 从真实界面选择两个文献键和两个 Bib 文件并预览，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-83dc9df8ea7c4156a1bfdcc839eaa16b.png；AW-B4-mcp1 原样执行实际附件中的首次请求，返回 one 的两个不同来源和 two 的唯一来源，再经真实 stdio 核多键引用、标签及注释／逐字排除。AW-B4-ui4 从真实方案 B 打开 CSV 精确选中 42，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-9c16ed590a6e479aa900134680e2111a.png；真实回复普通行显示共享 Q3/Q1，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/aw-b4-ui4-hover3.png。第二段普通行由受影响测试覆盖，未将临时编辑截图冒称第二段成功。来源变化后的拒绝由同组测试覆盖。ui2、ui4 host／observer／outer 均 0，输入桌面未切换且私有桌面关闭；自动翻译 false 和标题／单段／批量启动阻断已核。ui1 选择器误点项目树未形成交接；ui3 首次夹具证据偏移因 CRLF 错误 exit 1，修正后准备成功，随后 observer 因切换页面未重新附着 exit 1；均保留。业务 Python 子进程的 FakeHost／AW 专属根／私有端点证明、命令和结果在 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-B4-*。

AW-B3 功能批 28cbfd9ebb6fef1cd336c604550d9fb71720e641 普通 push、fetch 均 exit 0，HEAD 与 origin/master 一致。

AW-B3 实施：指定 TeX 文件的章节目录返回可直接用于 read_context 的选择器；按清单选择本次材料，未选项保留；BibTeX、sty、cls 可选范围作为只读证据。材料顺序以结构化索引传入并按原顺序返回原文，既有 scopes／evidence_scopes 调用仍可用。AW-B3-check4 受影响 Node 16 项和 Python 3 项 exit 0；check1–3 的真实失败分别为测试桩选择、测试项目发现及配置桩错误，已修正并保留。

AW-B3-ui1 实看五选二和剩余三条重新选择，截图 ui-acde2f76eace4ee98295698194c848a4.png、ui-96fec3b90c46469bb33a2773e5b2434f.png；实际附件输入 AW-B3-mcp3 的真实 stdio，逐字核 BibTeX、sty、cls 和证据／正文／证据顺序，章节目录中重复标题的第二项选择器原样回传并只读取本级。ui1 host／observer 0，outer 因结束时 Default 前景 HWND 变化 exit 1，原因未知；输入桌面未切换、宿主不在 Default、桌面关闭且无剩余窗口。AW-B3-ui7 实看同一混合顺序的复制预览，点击复制后由测试侧剪贴板替身记录，AW-B3-mcp5 以实际复制请求读取同序原文；host／observer／outer 均 0。ui5 单证据复制及 AW-B3-mcp4 亦 exit 0。两界面均实核自动翻译 false 和三类翻译启动阻断，未使用用户剪贴板。ui2 缺测试依赖未激活、ui3 测试代理触发受限 API、ui4 复制按钮等待过久、ui6 章节菜单选择器写错，真实失败保留；mcp1／2 分别是测试断言误取字段及将上下文误作精确选区，业务子进程均 exit 0，外层 exit 1，修正后 mcp3 通过。证据、截图、命令、实际退出与各业务 Python 自身 FakeHost／AW 专属根／非默认端点证明位于 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-B3-*。

AW-B2 功能批 7a4430d32a6a315cd1dd75ad4a1e4605b128555d 已普通 push、fetch，HEAD 与 origin/master 一致。

AW-B2 实施：MCP 增加按需问题目录、精确单题上下文及保留版本只读读取，使用审核工作台同源的实际阶段和固定块依赖；单题返回待处理编号、关联正文及共享回复关系，旧版本显示真实手改方案，已精简时仅提示不可读和已有 checkpoint。界面生成的回复交接附上该精确单题读取请求。AW-B2-check2 的受影响 Node 157 项、Python 3 项均 exit 0；check3 针对最后一处历史元数据修正 exit 0。

AW-B2-mcp2 真实隔离 stdio initialize／tools/list／tools/call 核同号不同文件、已接收 B 方案和待处理编号、共享回复、仅固定块问题、手改旧版本及精简 checkpoint；使用虚构论文，接受操作只在夹具。AW-B2-ui1 实际界面选择仅固定块关联的 Q5 并点击准备回复，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-b5f2c685aba347da8f687e8b02d7d682.png 已实看；AW-B2-mcp4 将实际附件中的首次请求和单题请求原样送入隔离 stdio，读回相同问题和阶段。UI host／observer／outer 均 0，自动翻译 false 与三类翻译启动阻断已核，私有桌面关闭无剩余窗口。原始请求、响应、命令、环境、真实退出及各业务 Python 自身 FakeHost／AW 专属根／非默认端点证明保留在 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-B2-*。

AW-B1 普通功能批 edfbb232b659812406f138f25c1f6affd831d77c 已普通 push、fetch，HEAD 与 origin/master 一致。

AW-B1 实施：无候选编号的回复交接按所选问题文件与原文生成精确 scope，保留已有编号范围；所选批注交接分离不含其他批注的 read_context 和按编号／批注版本／批注身份精确读取的 read_feedback，原按编号读法保留。任务和批注附件按 MCP 实际返回区分旧附件及旧服务，不笼统要求重启。AW-B1-check2 受影响非性能 Node 172 项 exit 0，check1 的两项 MCP 测试 exit 0；check1 的 Node 首轮 exit 1 是原断言未包含新增 include_feedback 参数，已更新后通过。

AW-B1-ui1 真实隔离界面仅勾选同项旧版批注并交接，实际附件原样输入 AW-B1-mcp1 的 stdio initialize、tools/list、tools/call，读回旧版原文与选区、仅所选批注；新旧版本分支分别返回 task_version_outdated 和 plugin_version_mismatch，宿主／observer／outer 均 0。AW-B1-ui2 因夹具新增 TeX 时未登记其角色，prepare 真实 exit 1；ui3 修正后从真实界面选择三个仅固定块关联的问题，生成 TXT、MD、TeX 三份附件，AW-B1-mcp2 原样读取附件中的三条首次请求，stdio 实际返回对应原文。ui3 host／observer 0，outer 因退出后 Default 前景 HWND 变化为 1、原因未知；输入桌面保持 Default、私有宿主不在 Default、桌面关闭且无剩余窗口，不改签。界面截图已实看，自动翻译 false 和标题／单段／批量启动阻断已核。真实失败、命令环境、全部 stdio 请求／响应及业务 Python 自身 FakeHost／AW 专属根／非默认端点证明保留于 D:/latex-writing-checks/review-pdf-insertion-20261201/AW-B1-*。

AV 交付完成。0.9.91 从 `117cc5bc4c1433bfc55b4b7ed425af6f6da85128` 构建一次，退出码 0。总控独立核对远端附注标签 `dacda3630caaf4f727b1556a662e8d794d7e95b4` 指向该源码，正式发布页的 VSIX、源码 ZIP 和 SHA256SUMS.txt 三份附件摘要逐一匹配本地文件。同一 VSIX 常规安装退出码 0，本机 manifest 和扩展登记均为 0.9.91，来源 vsix，已固定版本。安装日志保留 DEP0169 警告，现场命令与结果在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AV-delivery-*`。未重载或重启，当前活动进程加载版本未知。

AV 最终复审通过，返修 1；冻结源码 cc6b7d3f40524b722a4a0c86b61bbb72a8a75b34。发行预核远端 master 同此提交，本地输出及本地／远端 v0.9.91 tag 不存在，Release 查询真实 HTTP 404、exit 1；预核日志在 AV-delivery-preflight。按授权准备 0.9.91，同包发行与安装结果由总控集中核签，不重载或重启。

AV-delivery-checks 版本及 MCP／运行资源（含 preferences_ui.js）与源码测试入口闭包、两项 MCP 和发行工具检查均真实 exit 0；业务 Python child 的 FakeHost、专属根和非默认私有端点证明及命令日志随检查保留。

AV-R1 返修 1：未绑定问题的正文目录携带当前项实际保留版本及代数；历史读取前后核对会话、项目、实际归属和当前版本，仍仅返回只读正文方案及保留事实，已绑定路径继续可用。材料引文不再拼入作者目标；预览保留实际内容，最终交接使用首次 read_context 的 scopes／evidence_scopes 有序索引表示混合材料与所选章节，附件及明确复制路径均复用同一表示。controller-av-unbound1 和 controller-av-material2 原真实 exit 1 保留，在 AV-R1-node1 执行原 probe 均 exit 0；controller-av-material1 的夹具首败亦保留。

AV-R1-node3 受影响非性能组 172 项真实 exit 0，覆盖读取中归属、版本、会话变化，混合材料交错、作者补充、章节仅本级边界、实际首次附件与复制路径且不自动发送。node1 首次组真实 exit 1 为新测试未清除自己的复制结果；node2 真实 exit 1 为章节夹具使用标题文本而非完整 TeX 标题，修正后 node3 通过，日志保留。业务 Python child 各自证明 FakeHost、AV 专属根及非默认私有端点。

AV-R1-ui1 在专属未切换桌面的真实 Development 宿主中打开未绑定正文的保留历史，实看旧方案与当前方案及只读提示，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-4f94bc24ae8045558fc56c4e615d45a2.png；host、observer、outer 均 exit 0，Default 前中后 HWND 一致、宿主不在 Default、私有桌面关闭且无剩余窗口。专属 profile/workspace 实核自动翻译 false，标题／单段／批量翻译启动测试侧阻断。命令、环境、首败、证明与截图记录在 D:/latex-writing-checks/review-pdf-insertion-20261201/AV-R1-*；未访问真稿、默认管道或实网 AI。复审前不版本、构建、发行、安装或重启。

AV-B5 实施：未引用文献可从编译记录及文档中明确的本地 BibTeX 来源定位，多个来源同键时由作者选择，按 Unicode 正确定位；投稿导出按已确认编译文档分组，未明确归属的共享资源由作者选择，保留逐文件核对；侧栏增加备份与导出入口，导出、快照、恢复及资料迁移结果提供相应导航。补齐 AV-B4 新增 preferences_ui.js 的发行运行资源及新增测试的源码包、测试入口。AV-B5-node2 受影响 24 项、backup1 一项、python1 两项均真实 exit 0；覆盖真实文献解析、投稿导出及资源闭包。各业务 Python child 自证 FakeHost、专属根和非默认私有端点。

AV-B5-ui2 实际选择双 BibTeX 同键的第二个来源并定位到含补充平面字符后的第 2 行；按 main 文档分组导出并明确选择共享资源，核对五份输出逐字一致且不含未选 reply。ui3 实际从侧栏导出和恢复隔离快照，并点击结果导航；宿主、observer、outer 均为 0，翻译配置 false 及测试侧阻断已核。文件对话框由测试桩指定专属目录，系统查看位置及新窗口动作由测试桩拦截并记录目标，未验证系统实际打开。ui1 首次选择误点资源管理器、通知观察超时，observer/outer 真实 exit 1；原 checkcites 对虚构 aux 报告未引用文献的 exit 1 为其预期结果，记录保留。命令、环境、完整输出、截图和首败见 D:/latex-writing-checks/review-pdf-insertion-20261201/AV-B5-*。不访问真实论文、MCP 或实网 AI。

AV-B4 功能批 b5bedc8b97260ad6510756aff86b66b54e4e79c9 普通提交、进程级 HTTP/1.1 普通快进 push 和 fetch 均成功，HEAD 与 origin/master 一致。AV 五批交总控复审前不发行、安装或重启。

AV-B4 实施：保留论文背景与个人要求原入口，改为可按内容／来源检索和按类别筛选的多行编辑页，同页核对类别、来源、范围及启用状态；关闭编辑页时保留尚未保存的文字草稿，个人要求直接使用当前配置档案，无需论文或项目登记。迁移保留 schema 1 和原整体追加／替换操作，并支持先选类别及条目、对每条明确追加或选择替换对象，保存前以可读文字预览保留、新增、替换。AV-B4-node3 最终受影响 17 项 exit 0，实际 CLI 在隔离库中导入旧 schema 所选个人及论文背景、逐条替换并仅导出所选项，核对身份、内容和范围；AV-B4-python1 三项背景／个人身份和版本回归 exit 0。各业务 Python child 使用 FakeHost、专属根、私有端点并留证明。

AV-B4-ui1/7 在无文件夹的隔离宿主实际打开个人要求，保存两行及停用状态，回到列表实看；host/observer/outer 均 0。ui2 在虚构论文新增并回读多行方法、可核对来源和范围，按来源搜索后编辑／取消；host/observer 0，outer 因 Default 前景 HWND 变化为 1，原因未知，输入桌面仍为 Default、宿主不在 Default、私有桌面已关闭且无剩余窗口。ui3 测试宿主错误展开 VS Code API 而触发未授权 proposal，激活失败、outer 1，保留记录；ui4 测试选择器中 Enter 重新勾选而未确认，observer/outer 1，保留。ui5 修正后实看三选二及取消，ui6 最终可读迁移预览显示仅第一、三条，实际点击取消，host/observer/outer 均 0；文件对话框选择使用测试桩指定隔离 schema 1 文件，未模拟资料写入。截图、argv、环境、原错误与结果在 AV-B4-ui*；翻译实际关闭、测试侧标题／单段／批量阻断正向核验，未访问真实论文或实网 AI。

AV-B3 功能批 96eda936b261542abd25fb1d60ba541d9f1e7958 普通提交，HTTP/1.1 进程级普通快进 push、fetch 均 exit 0，HEAD 与 origin/master 一致；日志见 AV-B3-git1。

AV-B3 实施：章节向导读取实际标题、区分同名行号，可选择是否包含下级，并可与本项目临时材料清单合并；清单支持多文件选区、逐项移除与排序，CSV/JSON/log 以只读证据和 Unicode 码点范围交接。证据内容在读取时核对所选原文；章节选择保留 CRLF，与实际 read_context 源文本一致。AV-B3-node3 受影响 writing 测试、AV-B3-python2 五项 MCP 回归均真实 exit 0，覆盖多层重复章节、MD、CSV/JSON/log、中文和补充平面字符。各子进程 FakeHost、专属根与私有端点、命令及日志见对应目录。node1 因 Python 夹具配置及测试桩缺失真实 exit 1，修正后 node2/3 exit 0，保留原记录。

AV-B3-ui1/2 实看真实界面中的多文件材料预览，ui2 的实际请求经隔离 read_context 逐字匹配；未发送。ui3 误点同名文件树使选择器取消，observer/outer 真实 exit 1；ui4 未设置专属自定义对话框，确认对话框未被 CDP 选择器找到，observer/outer 真实 exit 1。ui5 实看重复标题第 7 行、仅本级和确认预览，host/observer/outer 均 0。ui6/7/8 实看章节与 MD、CSV 材料合并流程，host/observer 均 0，但 outer 均因 Default 前景 HWND 前中后有变化而为 1，原因未知，不能改签为 outer 通过；各轮输入桌面为 Default、专属宿主不在 Default、桌面关闭无剩余窗口。ui7 组合预览截图 ui-021d25224ff945dd84720d69c3f488d9.png 已实看，选第 7 行且不含下级；以同一实际 UI 请求运行隔离 read_context，真实 exit 0，逐字核对 MD、CSV 与 CRLF 章节范围。专属 profile/workspace 的自动翻译 false 及标题/单段/批量测试阻断已核，未发送、未调用真实 MCP 或实网 AI。全部运行、截图及首败保留在 AV-B3-ui*。

AV-B2 功能批 74ce02bd7a0c5177e9cd8565cc6ae7c6e6b666be 普通提交，HTTP/1.1 进程级普通快进 push 与 fetch 均 exit 0，HEAD 与 origin/master 一致；日志见 AV-B2-git1。

AV-B2 实施：批注管理按现有状态、暂留、用途与当前问题关联项组合筛选，显示问题专属批注或仅挂关联项及实际来源；跨筛选保留选择并单独计数。交接快照保留已注明问题的编号、文件和原文，以区分同编号问题。问题页可取消本题已选，显示本题与其他项数量及共享项影响；共享项仍按编号选择一次。AV-B2-node3 最终受影响非性能组 exit 0，包含问题归属筛选与选中问题批注交接身份；node1/2 也 exit 0。AV-B2-ui1/2 真实隔离界面实看跨两题含共享项的选择、取消、共享提示、来源区分、暂留筛选和筛选外保留；ui2 将选中批注交接到测试桩并核产物仅含所选项，未发送。ui2 MCP 版本检查与 Codex 上下文接收均为测试桩，不访问真实 MCP；翻译关闭和启动阻断正向核验，业务 Python 各自隔离证明、命令与截图在 D:/latex-writing-checks/review-pdf-insertion-20261201/AV-B2-*。UI 宿主/observer/outer 退出均 0，私有桌面关闭且无剩余窗口。

AV-B1 功能批 ed21c5ad034d8da8160f35c6bd97a68fa6c044b7 普通提交；远端预核 6499bd9，进程级 HTTP/1.1 普通快进 push exit 0，fetch exit 0 后 HEAD 与 origin/master 一致。此前文档推送 SSL EOF 仍为历史失败；本次命令及完整日志在 AV-B1-git1。

AV-B1 实施：用户已批准 AV1–15，唯一执行者 local/01a23687-8c0d-7153-a2f5-5a4e1df136e4，实核 gpt-6.1-terra/high、match/continue。问题卡增加独立于接收选择的正文方案对照，仍保留版本按实际审核项与批次只读读取、对照和显示精简状态；问题模式及无候选阶段页增加编号、原文、文件、阶段和本轮核对筛选。未恢复已退役的 AI 理由。审阅时发现方案对方案片段的批注需按两个方案的差异映射选区，已补齐宿主核对并覆盖片段及 Unicode 偏移；原文对照沿用原校验。AV-B1-node4 最终受影响非性能组 154 项 exit 0；node1 真实 exit 1 为旧测试按函数位置截取，调整排列后 node2/3 exit 0。完整命令和日志保留在 D:/latex-writing-checks/review-pdf-insertion-20261201/AV-B1-node*。

AV-B1-ui1 实际显示 A/B 正文差异与独立接收选择，随后历史控件不存在导致 observer/outer exit 1：夹具无批注，旧版本按现有生命周期已精简；保留首败。ui2 以真实批注保留旧版，实看只读旧版与当前正文；ui3 完成版本标签调整后再次实看，并搜索同编号同文件的 Beta 问题后跳至正确原文；ui4 实看仅固定块关联、无候选的 Gamma 问题及阶段。ui2/3/4 host、observer、outer 均 exit 0，输入桌面前中后未切换、专属桌面关闭无剩余窗口；自动翻译配置实际为 false，测试侧对标题、单段、批量翻译启动阻断正向验证。UI 业务 Python 子进程的 FakeHost、专属根和私有端点证明、命令、日志与截图保留在 AV-B1-ui*。未发送或访问实网 AI/翻译。筛选下拉可保留当前问题以避免筛选本身改变当前审核项；已精简内容不承诺恢复。

AV计划检查完成：按用户“继续检查功能扩展和完善计划，暂不考虑兜底”，基于0.9.90产品6499bd9及本地结案文档d61010e，只读审核正常入口/消费者与既有测试，形成plan顶部15项待审、五功能批。唯一Terra核问题审核/批注链，总控核任务/资料/工具/产物链及历史要求，无产品或测试写入、动态测试、UI、编译、真实MCP、实网翻译/AI或真稿操作。方案理由显示曾被误列，复核S阶段用户明确精简决定后排除；已向用户纠正，不能把字段存在或历史旧实现当当前界面承诺。其他已有AU能力去重，未新增退役或兜底。检查命令与候选交包保留于两聊天；rg无匹配的exit1是检索结果，不是产品失败。前轮文档push两次SSL EOF/exit1保留，本轮fetch exit0后远端仍6499bd9、本地d61010e，开始工作区clean；本轮计划与该待同步文档沿普通快进同步，不重写提交。尚未批准AV实施，无在途业务进程。

AU总控交付结案：五批22项及AU-R1通过，返修1；0.9.90唯一构建源码6499bd9c92c0dae298964755e8c5b2135699c11f，build.py exit0，未重建。附注tag对象9e06c3e23ac2983c95846112e85476e83c694523，远端target/注释源码和双包SHA正确。总控实时读取正式Release非draft/prerelease、恰三附件，并重算本地SHA256与API digest一致：VSIX c53973a7d0713599912483e27bc100a6ed46f4655d79e22e17b138b707cb9de2；source.zip e37052bb57b7edf400f41c87b25e7a70d3052713e1c639fc5f6f88476702db44；SHA256SUMS.txt 0f77352061b68fc3a0248b98fada5a27af5ce954eab232a20330febeadf44810。原同包code.cmd --install-extension无force、exit0，CLI及总控实际读取manifest/extensions.json确认为0.9.90/source=vsix/pinned=true；DEP0169警告保留。运行闭包、MCP两项、发行工具检查exit0和业务child私有隔离证明已核；首次tag push SSL unexpected EOF、查无tag后普通重试成功如实保留。全部证据在AU-delivery-*及执行聊天，原测试失败/界面限制/翻译联网未知不改签。未包后烟、未reload/restart，活动MCP加载未知；无在途、租约已全部归还。

AU现任执行者为 local/01a23687-8c0d-7153-a2f5-5a4e1df136e4，接替 local/01a2332f-0d6d-7823-8659-241b256c7e84；模型 gpt-6.1-terra/high 已实核，旧执行者已停写并释放全部租约。五批及必要界面验收完成后交总控复审，复审前不发行安装。

AU最终复审通过，返修1。0.9.90发行预核本地输出与本地/远端tag不存在、远端master为9cc61d42f1c61e6aeeaba906326a4159343cb210，Release查询真实404、exit 1；运行资源与源码入口闭包、MCP两项及发行工具测试分别真实exit 0。业务Python使用AU专属隔离根、FakeHost和私有端点。命令、环境及完整日志在D:/latex-writing-checks/review-pdf-insertion-20261201/AU-delivery-preflight和AU-delivery-checks。

AU-R1首轮复审返修1：私有快照按候选、固定审核块及回复例外中的已登记问题来源补齐文件，继续使用普通文件、项目边界和变更复核，未扩展投稿导出。总控原始controller-au-snapshot1真实exit 1保留；相同probe在AU-R1-snapshot1真实exit 0。AU-R1-regression2九项真实exit 0，覆盖候选和固定块关联TXT/MD、原文字节、恢复后实际问题阶段读取、批注版本及状态、无关私有文件排除、原归档和问题消费者。业务Python自身确认FakeHost、严格专属根和私有端点，argv/cwd/env/stdout/stderr及退出保留在对应目录。复用原真实UI，不改变入口。

上述返修及验证期间实际运行角色意外变为gpt-6.2-sol/high；发现后停止业务操作并同线程原位校准，下一turn实核resolved和observed均为gpt-6.1-terra/high、match/continue。现由正确角色审阅现有补丁和结果后继续提交，未重跑适用结果。

AU-B4功能批91aea5a2b15632d242ee7705c5fdbf1110d9fae1提交、push和fetch后与origin/master一致。AU-B5新增本窗口安装待激活提示、显式投稿文件清单、私有审核快照及恢复、精确删除资料和分类迁移冲突选择。旧Git审核对象导出新私有快照前须显式迁移；原有归档恢复入口保留。更新桩不下载或安装真实版本。node2受影响组79项exit 0；python2三项exit 0，核选定lua、不带私有PDF、候选/批注/版本恢复及不覆盖；mcp1三项exit 0，核资料项目身份和revision冲突。node1真实exit 1：缺TeX路径一项、两项旧断言与现行备份阻断文案不符，另发现恢复后下一次失败重复通知；补齐夹具、更新断言并修复重复通知后整组通过。ui1因选择器命中隐藏项observer/outer 1，保留首败。

AU-B5-ui2真实隔离界面删除两类选定资料、导出并恢复私有快照、投稿清单排除PDF且加入lua、迁移背景至另一项目；恢复状态与原状态一致，数据库核保留条目及目标项目。ui3在本地更新和安装测试桩下显示已安装但当前窗口仍运行旧版及显式重装入口，并实测冲突替换预览取消后个人资料和revision不变；未真实下载、安装或重启。两轮host/observer/outer均0，Default前中后HWND一致，私有桌面关闭无残留；autoTranslate=false及翻译启动阻断正向核验。截图、命令、隔离环境、原失败和业务Python的FakeHost/私有端点证明保留于D:/latex-writing-checks/review-pdf-insertion-20261201/AU-B5-*；更新提示截图ui-a63674bc77e944b6b1d1baa7e9bb6d31，迁移取消截图ui-6457ebc3f3cd41f58015111f54697076已实看。

AU-B3功能批c4cba2bbad066039c08f6d6c1f200f78e9bb9677普通提交、push及fetch后与origin/master一致。AU-B4区分正文单段及完整回复协议；只读任务不强制角色确认，预览明确角色状态；项目内TXT/MD仅明确选区进入上下文，未保存、越界及写作角色保护保留。AU-B4-node2真实13项exit 0；python4六项exit 0，涵盖未初始化和已有审核状态的文本选区、协议、角色写入保护与完整回复；业务Python子进程自身记录专属根、FakeHost及私有端点。python1真实exit 1暴露原有新稿选区漏返所选TeX文件头作者要求，修复后python2/3/4 exit 0；node1因夹具缺Python路径和新增测试桩问题四项失败，保留原记录。

AU-B4-ui2隔离Development宿主使用真实chooseTask与真实编辑器，鼠标划选虚构Markdown后分别从任务选择进入仅选区和只读讨论，最终预览均实看文件名、准确选中文字及未确认角色，取消且未复制或发送。该宿主使用测试入口调用产品chooseTask，未验证确认后连接或交接。宿主/observer/outer均0，Default前中后HWND一致、宿主不在Default、私有桌面关闭且无残留；专属profile与workspace的autoTranslate=false实核，测试侧阻断标题/单段/批量翻译并记录，业务角色扫描子进程自身证明专属根及私有端点。截图ui-82636f0df5b04b0e837ddd8bcafbc5d6和ui-2cfb28051e54447fa14e3399f754379c已实看。ui1因缺LaTeX Workshop依赖未激活，手动经私有CDP关闭宿主，observer/outer 1，Default前后HWND不同、来源未知，桌面关闭且无残留；不冒称通过。命令、环境、首败、日志和截图均保留于AU-B4目录。

AU-B1进行中：AU-B1-pdf1真实编译证明includeonly排除章节仍误列shown，exit 1；pdf2夹具根配置错误exit 93；pdf3修正夹具exit 0。pdf4补测发现摘录未计入SyncTeX及缓存复用漏校验选中章节，真实exit 1；修后pdf5五项真实exit 0，覆盖排除章节、缓存选中项、带引号与多层包含、回复和摘录。node8受影响非性能组152项exit 0，含暂缓、源变化、项目重开及正式/审核PDF时序。证据均在D:/latex-writing-checks/review-pdf-insertion-20261201/对应目录，原失败不覆盖。

AU-B1-ui1实际隔离界面中暂缓1、列表接收被拒、恢复后接收1、生成PDF后拒绝2；host/observer/outer均0，Default前中后HWND一致。AU-B1-ui2真实两章节includeonly编译与画布实看候选1，shown及targets仅1，host/observer 0；outer 1因Default HWND前854636、中后15991058变化，来源未知，输入桌面始终Default、宿主未在Default、退出无残留；保留失败，不改签。跨项目重开和单项拒绝后的界面PDF状态仍待实测，B1尚未完成或提交。

AU-B1-ui3多项目启动时，项目级关闭翻译设置未作为工作区全局设置生效，虚构候选页面显示Bing自动翻译，实际启动review_translate.py；该实现会访问微软翻译端点，是否实际发出或成功未知。发现后立即关闭隔离宿主，host/observer/outer 0、私有桌面已关闭无残留；只涉及虚构夹具，无真实论文。后续多项目验收必须同时在专属profile关闭自动翻译并在夹具拦截翻译子进程，原证据保留。

AU-B1-ui3相关翻译子进程经精确命令行只读检查已无残留，既有日志不能确定请求结果。ui4启动后因收到新增安全裁定而正常关闭，未用于完成验收。ui5/6在切编辑器后观察脚本未及时重新附着，observer/outer各1，保留记录。ui7按实测配置autoTranslate=false且测试侧对标题、单段、批量翻译启动统一拒绝并正向核验；真实界面从A切B，B无PDF时只提供标为其他论文的A供明确选择，B生成后重开选择列表将B标为当前论文并置首，实际选择B。ui7 host/observer 0，outer 1因Default HWND退出时变化、原因未知；输入桌面始终Default、宿主未在Default、私有桌面关闭无残留。

AU-B1-ui8同样正向核验翻译关闭及测试侧阻断，实际生成审核PDF、拒绝当前项并展开菜单；截图ui-bd8575193b6a46dc95cf77b4db0f9268实看状态显示“审核 PDF 待...”而文字因菜单宽度截断，不能宣称完整文案已目视核实。host/observer 0，outer 1：Default HWND前中9113104、后12060640，来源未知，输入桌面始终Default，宿主不在Default、私有桌面关闭无残留。审查时发现旧缓存无included_files时不应误拒合法目标，已改为重新生成；pdf6五项真实编译exit 0，含模拟旧缓存重建及排除章节检查。各项原始运行和截图保留。

AU-B1功能批822844d26b307cf9fa39e60d88f8c18370389a9d普通提交、push及fetch后与origin/master一致。AU-B2完成列表选区进入现有目录、共同要求和逐项方案，批注用途筛选与决定摘要；保留推荐项快捷入口和原草稿、版本及会话保护。node3受影响非性能组真实exit 0；ui1实际非连续选择1/3，保存仅讨论批注、按用途筛选，再接收1(B)/3(C)，虚构源码核其余项不变。ui3用模拟已精简状态，真实界面显示保留的已接收状态、B方案与关联问题；ui4修正目录两处方案显示不同步后实际选B并实看两处一致。ui1–4 host/observer/outer均0，输入桌面始终Default且各轮前中后HWND一致，私有宿主不在Default、桌面关闭无残留；自动翻译关闭和标题/单段/批量阻断均正向核验。ui2为未精简摘要旧文案验证，ui3为最终文案；实际业务child隔离证据、命令及截图在对应AU-B2目录，未发送或实网AI。

AU-B2功能批8941b04f0a74371324a066436fda5324d36ca812普通提交、push及fetch后一致。AU-B3引用检查使用实际编译记录及可识别的本地直接包含关系检查已保存或未保存的依赖变化，不声称识别动态TeX；选工具同步插件自有配方和运行环境，保留作者修改；敏感宏扫描排除注释及字面内容，活动命令仍阻断。已限定移除不可达旧Git格式化链及其专属测试，保留真实格式化、逐行保护、环境、备份及历史命令不注册检查。AU-B3-probe2原三项真实exit 0；node6受影响组30项真实exit 0，含真实tex-fmt、checkcites及所选latexmk版本调用、作者配方保留、记录依赖及未保存内容；专属测试目录和私有TeX环境，未改全局设置或安装。完整argv、cwd、env、stdout/stderr与退出在对应AU-B3目录。

AU扩展总控结案：按用户至少15项要求，将首轮5项和新增17项去重为AU1–AU22，完整触发、依据、建议边界和验证限制登记plan顶部。核隔离原始run/失败、关键探针与单项拒绝/列表决定/PDF重开、导出及资料消费者；AU-controller1三项对应实际handler/纯函数而非全局工具调用，Python导出/includeonly证明实际FakeHost与私有endpoint。includeonly只证明源图与排版范围有差异，最终还经过fls过滤，尚不足断言完整审核PDF错误，明确列待验证。确认在用格式化/环境消费者保留，AU22仅建议经批准处理已退役注释流程的不可达Git实现和专属旧覆盖，当前不删代码或测试。首轮五项结案记录仍为历史子阶段，本次22项取代其数量及后续分组。原始失败全部保留；仅三份既有计划文档集中同步，产品/测试/版本/配置不变，无新UI或发行，无在途，租约归还。

AU扩展只读检查：当前基线2d13a972887389d841db648336192c162e127056、0.9.89。隔离Node宿主复现AU-postponed1：暂缓1后从底部列表接收，仍调用decide-batch；以捕获桩阻止真实决定，exit 1。AU-single-reject2：首次审核PDF构建返回前单项拒绝1，保留项2仍收到“PDF 最新”及旧navigation，exit 1；AU-single-reject1为已完成构建后拒绝，实际状态转待更新，exit 0，不将其误报为同一通过。AU-reopen2：项目B打开PDF实际打开A路径，exit 1；AU-reopen1因夹具未打开审核页先报TypeError，原样保留。以上均非真实UI/编译。

AU-includeonly1真实source_graph包含编译排除章节，exit 1；includeonly2中pdflatex exit 0但错误假设fls不探测被排除文件，断言exit 1保留；includeonly3以pypdf实际确认PDF只有chapter1，source_graph仍含chapter2，外层exit 1，pdflatex真实exit 0，未声称完整审核PDF和画布已复现。AU-export1实际export_sources对虚构项目包含未引用private-review.pdf、未包含自定义analysis-helper.lua，exit 0；未上传，无真实论文。各Python业务子进程的FakeHost、专属根、私有endpoint证明及命令/日志在对应目录。AU-controller1按总控要求用Node内存设置与工具桩观察三项，检查子文件较新仍以旧aux调用checkcites、选择新latexmk后受管理配方和environment仍旧、纯注释敏感宏触发缩进拒绝而真实catcode仍拒绝；三项断言各失败，聚合exit 1，不冒称实际checkcites/编译/全局配置操作。所有原命令、cwd、env、stdout/stderr及失败保留。

附加候选依源码证据区分：批注管理缺用途显示/筛选；底部树只接收推荐A而审核页目录已有逐项选方案；投稿导出扫描全部常见扩展且UI不能传已有extra，宜预览精确文件并可显式加自定义依赖；独立本地审核归档/恢复后端存在但无对应产品命令，可选面向作者入口并明确隐私；已处理关联项仅提示查Git，可选只读展示仍保留的决定元数据而不恢复已精简正文；旧PDF重开缺项目归属已实测。上述可选项不是已授权开发；不建议未经迁移依据退役旧入口。全程未更改产品/测试/配置/版本，不提交/发行、不真实UI/实网AI/默认pipe/真实论文、不性能或清理。

AU检查结案：总控已核执行者AT8-audit1的实际脚本/argv/exit1与sourceOnly/intent调用链；新增入口文档核对确认完整回复规则未同步、当前项/所选项标签含糊，列表共同返修为已有能力的接线建议。另以controller-au-updates1本地Node桩观察安装后推迟激活、再次手动检查会重复提供同版安装，虚构v0.9.90、零实网/真实安装，offers=2/installCalls=2，观察断言exit0。五项建议及未测边界汇入plan AU，尚未实施；无足够依据删除现有功能。产品仍0.9.89，全部租约归还，无在途。

0.9.89后功能检查：对问题关联、批注/候选、列表批量决定、PDF、备份/导出和配置更新的实际入口及消费者做有界只读检查，不修改产品或自动退役。发现待修候选：正式源码PDF首次构建尚在返回时，对同论文另一审核项执行列表批量拒绝，selectedBatch更新repo级pdfIntents，使sourcePDF结果被丢弃；隔离宿主消息复现AT8-audit1真实exit 1，状态从“正式 PDF 正在更新”转“PDF 尚未核对／待更新”，未打开PDF。为Node夹具，未运行真实TeX/界面，不影响正文或决定；实际argv/cwd/env/stdout/stderr在AT8-audit1，脚本AT8-source-pdf-case.cjs。此前已实现共同批注入口在审核页目录（inline_review.js的batchNote与review_workbench_client.js），不将其误报为不存在；列表选区是否接入该入口为可选体验，非已证缺陷。无明确可安全退役功能；旧入口/数据兼容应保留。未做全仓、真实UI、实网AI、系统URI、真实论文或性能验证。

AT7总控结案：实际复核远端附注tag v0.9.89对象e0aa87c75e5b766edae901f88e3e6de1c99de98d及target 8770250af4b39b84d93037730fe74e333c91a08b、注释源码/双包SHA；正式Release非draft/prerelease，恰三附件，API digest逐项等于本地重新计算SHA256及SHA256SUMS所列包摘要。实际安装manifest/extensions.json为0.9.89/source=vsix/pinned，原安装argv无force、exit0，唯一构建exit0。复用已核AT7功能与R1回归、真实私有界面证据；必要发行检查通过，无新产品更改或包后测试。全部租约归还，集中记录结案；未重载或重启，活动MCP加载仍未知。下条待核签已经完成，原预期404、DEP0169及UI失败记录保留。

AT7发行安装待总控核签：唯一构建源码8770250af4b39b84d93037730fe74e333c91a08b已普通push/fetch同步；scripts/build.py --output D:/GitRepo/texscholar/dist/v0.9.89唯一构建真实exit 0。附注tag v0.9.89对象e0aa87c75e5b766edae901f88e3e6de1c99de98d指向该提交，注释含SOURCE-COMMIT及双包SHA。正式Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.89 非draft/prerelease，恰三个附件API digest与本地一致：VSIX bfa7d3358386e675a5734a79ac2c6ac1724c9c063f2f77e3f115a3acdea9090e，source.zip ec56e7a419e3f408979da6ebb57c066e0b8873c10137858ef6dd4931b2d5935e，SHA256SUMS.txt bfc6a35d38ca38eb15c0f773bb4720fa5fd8487fe510efb647b8a311c0729ca1。同一VSIX通过code.cmd --install-extension无force实际安装exit 0；CLI、manifest及extensions.json核0.9.89/source=vsix/pinned，Node DEP0169警告保留。完整日志及实际命令在AT7-delivery-*；未包后烟、未重载/重启，活动MCP加载未知。

AT7发行准备：总控复审通过，返修1。0.9.89本地输出目录及本地/远端tag不存在，远端master为c05cbab3c8427f37db9a39443a9d65343e300ec9；正式Release预核404，实际exit 1按预期保留。隔离运行资源/版本/MCP入口闭包、MCP两项和发行工具测试均真实exit 0；业务Python子进程自身确认FakeHost、AT7专属根和非默认private endpoint。实际argv/cwd/环境/日志与退出在D:/latex-writing-checks/review-pdf-insertion-20261201/AT7-delivery-preflight和AT7-delivery-checks。活动宿主/MCP加载状态未核，不重载或重启。

AT7-R1：总控首轮复审返修计数1。controller-at7-first-pdf2以宿主消息夹具真实复现首次PDF尚无navigation时拒绝另一项，旧结果错误标“PDF 最新”，exit 1；first-pdf1夹具缺inputs，exit 0不作为通过。修复原inlinePreview入口沿既有pdfIntents及generation/session校验首个构建和异步完成；已关联PDF的既有处理保留。AT7-R1-node1按总控原失败用例实跑exit 0；node2三项exit 0，覆盖拒绝/删除首次旧快照不登记、不标最新，后续新构建正常及已有导航回归；node3受影响非性能完整组146项exit 0。实际argv/cwd/环境/stdout/stderr/退出位于D:/latex-writing-checks/review-pdf-insertion-20261201/AT7-R1-node*。本轮为Node宿主桩，未真实编译，复用原ui2/ui3，不另开宿主；未更改性能覆盖或超时。

AT7执行：总控local/01a235d3-eeed-7be3-8285-aa5046b9d1e8，执行者local/01a2332f-0d6d-7823-8659-241b256c7e84；用户已批准整批，审核返修0。列表支持原生多选、数量、工具栏及右键接收推荐项/拒绝/删除；批量操作固定项目、批次及版本，删除保留源文件、已接收事实、固定块和编号，仍被未选项引用时阻止。已有关联问题按固定块保留；无可保存关联的旧记录明确阻止。拒绝/删除使关联审核PDF标记待更新，并阻止旧构建将状态恢复为最新，不自动编译。

AT7-check1/2/3分别为隔离Python定向检查，真实exit 0；check3三项涵盖批量删除、原文/编号及依赖保护、问题关联保留和待适配回复拒绝。每个业务Python子进程在专属根内证明FakeHost及私有非默认端点。AT7-node1–6保存完整argv/cwd/环境/stdout/stderr/退出：node1参数空格导致运行13项而非预期筛选，均通过；node2单项、node3 142项、node4 143项、node5 PDF旧构建定向、node6受影响非性能组144项均exit 0。明确排除未授权的personal-use性能用例，未改变既有测试配置。所有目录位于D:/latex-writing-checks/review-pdf-insertion-20261201/。

AT7-ui1专用端口10018被现有PID占用，observer/outer真实exit 1、host 0，未操作该进程；原记录保留。ui2专属私有桌面/profile/pipe/CDP，实际Ctrl选择1/2接收、3/4拒绝，Shift选择5/6经精确ID确认删除，源码及固定块保留；截图逐图实看，详见ui2目录和CodexUiCaptures。工具栏宽泛选择器及确认按钮定位各曾失败，改用可见目标后完成；保留实际工具输出。host/observer 0、outer 1：Default前中HWND 12060640、后854200，原因未知；私有宿主不在Default、桌面关闭且无残留。ui3使用最终数量显示实现，实际Ctrl选择不连续1/3、实看已选2及右键菜单，再点击拒绝，核仅1/3改变；host/observer/outer均0，Default前中后HWND 2493284，宿主未在Default且无残留。截图ui-1b29e05c16c741b595b560a8a7f3a6cb、ui-3a418bceb45345f3a7fd11a2b2e4fea2、ui-74b2afa7c3144011bb4d2d46199652c5、ui-3d867e97874f46509be7b26aa6cf567d均在C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/并已实看。ui2使用备份排队桩，未做实际Git备份、系统URI或实网AI；PDF状态的新改动由node5/6宿主消息链验证，未再次真实画布操作。活动宿主/MCP是否加载新代码未知；尚未版本、打包、发行安装或重载重启。

AT总控最终结案：AT1–AT6/R1及专属界面补验通过，0.9.88正式发行同包安装；全部租约已归还，无在途。总控实际读取本地/远端附注tag对象`3c876385f60fba9b91551007d238d678d7cbe5bb`，目标唯一构建源码`5a63481794900512b4305956d775a825de1dfd6c`，注释SOURCE-COMMIT及双包SHA正确；正式Release非draft/prerelease且恰三附件，API digest逐一等于本地重新计算摘要。VSIX `cf984041bea260de11536045be4921599ee0117f8c2510c2744c568004244a48`，source.zip `0419b7aa1c5b79396997a85fed08eaf4c1ab863728fe84c6f771a2660c5eae1b`，SHA256SUMS `13549dc10430146966aa68713cf512ee942e10a16537fd436841a41f5a28e2f2`。实际manifest/extensions.json核为0.9.88/source=vsix/pinned，原安装无force、exit0；唯一构建、发行资格MCP两项及发行工具十三项exit0，日志在AT-delivery-*。预期404 exit1、Node DEP0169及UI首败/outer1均保留。未新增包后检查或重载重启，活动MCP加载未知。AT7仍待审核；下文旧待办/延期均保留为当时事实，不再作为AT1–AT6阻塞。

界面补验交包：执行者 local/01a2361b-8a43-7440-96bf-498d63abafce，源码 HEAD 0df2593fe23b8f0f035b2a0770480b4ed31c7696、0.9.87；ui6 副本与当前 152 个源码文件逐字节一致，main.js 仅增加夹具首尾包装且文本核对一致，package.json 一致。虚构夹具中 hg v2 和相邻独立 hh v1 实际画布各占审核块，三个短标题各占一行、回答段距自然、外层 article 编译正常；页面标签与 PDF hg v2 一致。截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-6af5f42e24de407187ec3210e875b901.png`。先选 hh，再对真实 PDF 画布 hg First answer 发私有 CDP Ctrl 单击，页面实际切回 hg，step-3/5 及 reverse-target.json 为证；页面定位经私有 URI 桥返回 ok、目标页1坐标，未测系统 URI 分发。真实 PDF 编译 0，reverse helper 0，host/observer 0；ui6 outer 1 是 Default 前/中/后 HWND 2493284/15991058/54986994 断言，来源未知，输入桌面始终 Default，私有宿主不在 Default、窗口清空且桌面关闭；保留原始失败，不称 outer 通过。ui4 单项定位 host/observer/outer 均 0，前中后 HWND 15991058，私有桥 ok。ui3 selector 多匹配导致 observer/outer 1、host 0；ui5 构造邻项时结束位置未包含换行，prepare/outer 1，宿主未启动；全部原始记录保留。各截图非空 2162×1355 并逐图查看。专属 profile、CDP、FakeHost、私有 pipe 与本地确定夹具，未接真实稿件或默认 pipe；未实网 AI、系统 URI。自有宿主及子进程已退出，交回 UI/测试租约，不改产品、版本、发行或 Git。完整 argv、cwd、日志、截图路径与退出见 `D:/latex-writing-checks/review-pdf-insertion-20261201/AT6-ui3`、`AT6-ui4`、`AT6-ui5`、`AT6-ui6`。

现任总控local/01a235d3-eeed-7be3-8285-aa5046b9d1e8；原执行者local/01a2332f-0d6d-7823-8659-241b256c7e84继续独占执行租约，AT-R1返修计数1，AT6已获用户批准并入本次交付。

AT发行准备：总控最终复审通过并核新执行者界面补验；0.9.88预核本地目录、local/remote tag均不存在，远端master仍0df2593fe23b8f0f035b2a0770480b4ed31c7696，Release API预期404实际exit 1；原日志AT-delivery-preflight。版本/运行资源/源码测试入口闭包、隔离MCP两项与发行工具十三项AT-delivery-checks均真实exit 0；业务Python child自身证明FakeHost、专属根与非默认端点，日志及实际命令保留。用户活动宿主与MCP加载未知；不重载重启。

AT发行安装待总控独立核签：源码提交5a63481794900512b4305956d775a825de1dfd6c已push/fetch同步；唯一构建exit 0。v0.9.88附注tag对象3c876385f60fba9b91551007d238d678d7cbe5bb指向该提交，注释记录源码提交与双包SHA。正式Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.88 非draft/prerelease，三个附件API摘要与本地一致：VSIX cf984041bea260de11536045be4921599ee0117f8c2510c2744c568004244a48，source.zip 0419b7aa1c5b79396997a85fed08eaf4c1ab863728fe84c6f771a2660c5eae1b，SHA256SUMS.txt 13549dc10430146966aa68713cf512ee942e10a16537fd436841a41f5a28e2f2。同一VSIX无force实际安装exit 0；CLI、manifest及extensions.json核版本0.9.88、source=vsix、pinned。Node DEP0169警告保留；完整命令与日志在AT-delivery-*。未重载/重启或做包后烟，活动MCP是否加载未知。

AT6：用户明确允许将尚未完成的界面/画布人工复验留待其自行检查，不再启动或重跑宿主；已做部分与未确认分开报告。ui1真实界面人工编辑虚构hg并保存为v2，审核PDF编译0且画布实看三标题、相邻回复，但PDF版本标签误显v1；修正后ui2界面显示v2且PDF编译0，按用户要求停止画布复验。ui2 host/observer 0、outer 1，Default前后15991058、中12060640，来源未知；宿主不在Default、私有桌面已关闭无残留，原始日志截图保留。最终版PDF标签、段距及相邻边界的实际画布待用户手查；接口和TeX编译结果不代称画布通过。

AT6-check10/11各三项真实exit 0；check11含实际MCP新增和原ID返修、手工候选CLI、旧single-unit身份及陈旧版本保护、确认角色与固定块边界。真实TeX编译覆盖三标题和enumerate编号列表及相邻待审项，检查PDF内容及版本标注。完整argv、cwd、环境、业务child FakeHost及AT6专属根/私有端点证明、stdout/stderr/退出码保留对应目录。用户真实hg及论文未访问；无标记且无明确授权边界的相邻回复不自动识别，仍需明确范围。原check1失败及check4排版问题保留。

AT6-check12三项真实exit 0，另核多段回复原文块手工保存后仍待审、版本不变且未自动接收。最终画布复验按用户指示延期，活动Codex MCP加载版本未核；不能将仓库隔离服务结果当作活动连接已更新。

AT6-check13增加缺失标记恢复验证时，夹具以LF长度计算CRLF结束位置导致真实exit 1；保留原日志。check14按实际换行边界定位，三项真实exit 0，核多段回复保存后按原块ID恢复标记并保留候选版本。

R1功能批9b63f39822672105db8e81794c2e9c0a6a238675普通提交、push及fetch核HEAD==origin/master；plan/index含AT6与待审AT7支持差异留AT6批。AT6正在实施：AT6-check1因夹具未先登记问题导致确认例外失败，真实exit 1保留；check2修正夹具exit 0，check3两项多段回复/已确认角色与问题的入口检查exit 0。check4真实审核PDF编译exit 0但实际渲染将标题和正文拆成多个对照块，视觉要求未通过；修正为完整回复一组后check5编译exit 0，渲染图实看三个标题独占行、回答紧随其后。上述为局部检查，尚未完成相邻审核项、实际私有UI及全部规定验收，不得当成AT6完成。

AT-R1-ui4：按用户要求重开独立私有宿主，实际完成跨文件缺失标记恢复、接收正文3、界面显示原回复需重新适配；隔离bare备份提交e7e7c7df76d0de47d9942410e01333e3055e98f2并精简3。host/observer均exit 0，宿主不在Default，无残留且私有桌面关闭；Default前/中HWND 12060640、后2493284，outer真实exit 1，原因未知，整轮安全验收未通过。截图逐图实看，完整记录在AT-R1-ui4；ui2/ui3的outer失败同样保留。继续AT6不冲突准备，R1未作为成功提交。

新总控只读核ui4完整启动与输入链、专属桌面及结果并实看关键截图：CreateDesktopW与CreateProcessW的私有lpDesktop，专属CDP及私有pipe，无SwitchDesktop、SetForegroundWindow、系统SendInput或clipboard；Default采样无宿主窗口，after PID与私有GUI不同。HWND变化来源仍未知，outer 1原样保留；以实际桌面/输入隔离及退出无残留证据解除该代理指标造成的阻塞，不改变不触用户桌面要求。总控首次PNG尺寸脚本因误假设尺寸exit 1，按原始PNG核14张均2162×1355后exit 0。

AT-R1定向结果：AT-R1-check1九项真实exit 0，覆盖跨文件恢复、accepted_fact、同文件/不同范围及TOML三引号/多行；AT-R1-probe1原红例同流程修后exit 0。AT-R1-node4完整setup组11项exit 0，AT-R1-probe-node1用旧版实际apply生成重复后显式替换exit 0；node1因未设置LOCAL_LATEX_GIT首败exit 1，原日志保留。AT-R1-ui1真实专属profile完成旧重复替换且保留其他配置，host/observer/outer均0；AT-R1-lint1使用ui13专属profile保存的Python及参数实际运行隔离ChkTeX适配器exit 0。所有日志及业务child隔离证明均位于对应AT-R1目录；未操作真实论文或默认pipe。

AT总控首轮集中审核未通过，执行返修1：实际读最终18文件差异、相关定位/配置/决定消费者、原命令及隔离证明；三条未覆盖支持分支独立红例`controller-at-restore-move1`、`controller-at-mcp-value1`、`controller-at-duplicate-config1`均真实exit1，完整argv/cwd/env/日志/result保留，Python自身正向FakeHost/专属根/非默认endpoint。分别确认跨文件恢复后新正文3已接收仍被旧2阻断、合法三引号command被截值导致更新失败、旧版真实apply造成的工具/配方重复在本版明确替换后仍为2份；修法/验收与复用边界见plan AT-R1。总控实看ui21步骤10→11为审核项3→正确子文件审核项4及审核/正式PDF画布，ui12原a返修v3画面；该反向定位符合现有候选路由，不宣称原稿编辑器或系统URI分发。既有UI13仅证成对配置保留，需补实际隔离lint消费。总控未改产品，三docs支持差异随返修完整功能批同步；交回全部执行租约给原Terra，不提前版本/发行安装。

AT执行冻结交包：五批及组合修正已提交推送，当前HEAD与origin/master均为 `6d9ac5e53bc32f126c0001194e83cc154ee6d80a`；仅本execution留dirty供总控集中结案，plan/index未再改。最终审核返修0。停止产品、测试、UI/PDF、备份、Git及execution写入并交回租约；独立宿主均已退出，无本轮在途命令。等待总控最终审查，未版本、构建、发行或安装。

`AT-ui21` 独立样例使用含只读事件日志的隔离源码副本：审核PDF包含带引号子文件候选4并实际渲染；先切到审核项3，再在真实Workshop画布向专属viewer iframe发Ctrl加鼠标，Workshop reverse SyncTeX命中生成子文件，审核页实际从3切到正确子文件候选4，选择事件对应当前PDF与目标；先前ui19/20保持在4，无法仅凭不变页面判定失败。随后页面正向定位经私有pipe桥成功，接收4后 `AT-formal3` 实际latexmk exit 0，原生正式PDF画布实看 Updated section context，与子文件源码一致。host/observer/outer均0，Default前中后HWND均15991058，宿主不在Default，逐图实看。该反向定位落到候选审核项，非宣称打开源码编辑器；私有桥不证明系统URI分发。

`AT-ui22` 独立profile实际普通导入保留同名工具冲突，明确确认替换后应用1项，再普通导入应用0项；设置回读同名工具仅1项。host/observer/outer均0，Default前中后HWND均15991058、宿主不在Default，逐图实看；Workshop为配置声明桩。首次PowerShell以对象解析设置文件因*.pdf与*.PDF键大小写冲突失败，改用AsHashtable回读成功，原工具输出保留。

`AT-ui20` 新隔离宿主补充只读选择事件观测：真实Ctrl单击审核PDF后Workshop定位生成目录子文件，选择事件kind=3、当时active为生成文件，仍未见回到原稿或审核项；待区分夹具焦点与产品路径。host/observer/outer均0，Default前中后HWND均15991058、宿主不在Default；逐图实看，未测系统URI。

`AT-ui19` 新隔离夹具中源映射含子文件候选4及SyncTeX；首次对外层page发Ctrl单击未见Workshop事件。定位CDP目标发现PDF位于独立iframe，向该专属iframe发送真实Ctrl鼠标按下/释放后，Workshop日志明确收到reverse_synctex并定位生成目录内section name.tex，但未观察到转回原源码或审核项，不签反向定位通过；是否夹具焦点或产品接线原因尚待查。host/observer/outer均0，Default前中后HWND均15991058、宿主不在Default；截图逐张实看，未用系统URI分发。

`AT-ui17` 因动作文件直接复制时观察器读取遇 EBUSY，host 0、observer/outer 1；未完成业务。`AT-ui18` 私有宿主实际打开空格子文件候选4，审核PDF真实编译exit 0且原生画布实看候选；界面接收4后 `AT-formal2` 实际latexmk编译exit 0，正式PDF画布实看 Updated section context。PDF上双击未观察到反向定位；只读Workshop实际脚本发现默认触发为Ctrl+单击，因此该尝试不证明产品故障，反向定位仍未实测通过。host/observer 0、outer 1：Default前中HWND 2493284、后15991058（同PID），宿主不在Default；变化原因未知，不能签该轮私有UI通过。所有步骤/截图与失败保留；系统URI经私有桥，未测系统分发。`AT-formal1` 实际编译exit 0，提取PDF的fitz与Node pdfjs尝试分别因缺模块及缺DOMMatrix失败，未装依赖；其内容不据提取结果签通过。

`AT-ui16` 新隔离宿主实际准备并打开alignat候选4，审核页公式渲染；真实审核PDF exit 0、shown_ids为4/3，点击定位经私有URI桥，画布实看原a=b与候选a=b+c。host/observer/outer均0，Default前中后HWND均2885966、宿主不在Default；逐图实看，不称系统URI分发已测。

`AT-ui15` 实际准备alignat候选4并在私有审核页显示公式，审核PDF真实exit 0、shown_ids为4/3，定位经私有URI桥，原生画布实看原公式及候选a=b+c。随后观察器将Playwright专用伪选择器误传给原生querySelector而失败，host 0、observer/outer 1，不能签该轮界面整体验收；首次viewer-capture.json被同一观察脚本再次写入，原截图文件仍保留，实际记录为覆盖而非另存，后续不重复覆盖。未验证系统URI分发。

`AT-ui14` 独立夹具中移除块标记后，私有桌面实际选中完整原段（含作者注释）、切回审核页、选择恢复标记、预览并确认；页面显示块已重新关联，候选仍待审且未自动接收。host/observer/outer均0，Default前中后HWND均2885966、宿主不在Default，截图逐张实看；该轮覆盖同焦点问题的缺失标记修复入口。

`AT-ui13` 新专属profile实际导入配置、编辑器仅给ChkTeX参数追加`-v0`、执行恢复，磁盘回读仍为Python解释器与完整适配器参数（含原`-q`及新`-v0`）成对保留；host/observer/outer均0，Default前中后HWND均2885966，宿主不在Default，逐图实看。Workshop仅配置声明桩；未在此轮调用真实lint。一次回读误查不存在的outer-run.json，实际为run-run.json，原工具错误保留，不作产品失败。

`AT-ui7` 专属profile与Workshop配置声明桩：鼠标实际选择普通导入，输出明确保留同名工具冲突；再确认显式替换并重复导入，输出分别为应用1项及0项，设置文件中工具仅一项。随后在专属设置编辑器尝试整体输入修改参数，观察器截图超时、observer/outer exit 1，host 0；恢复及后续验证未完成，不能将整组签通过。Default前中后HWND均2885966，未操作用户桌面，全部截图及失败保留。

`AT-ui11` 观察器读取尚被复制占用的动作文件报EBUSY，host 0、observer/outer 1，未完成业务；原证据保留。`AT-ui12` 使用原子发布动作文件，最终源码在私有Development桌面实际完成完整块移动、选择目标、预览并确认重新关联，接收正文3；审核PDF真实编译两次exit 0，子文件候选画布实看，正向定位经私有URI桥；原a按ID以本地确定夹具返修v3并在界面接收。隔离bare实际备份并精简3/a，提交分别为a5ff73b03484694155f65c0f9b061db08a55433c、856c57f1e39070e37fc69ea3c2d1306277343317。host/observer/outer均0，Default前中后HWND均2885966，宿主不在Default，逐步截图实看。Git资格使用本地桩，URI非系统分发，未用实网AI；其他规定UI及反向定位仍待验收。

AT组合修正（总控裁定为已批准AT2入口及其受影响消费者，最终审核返修仍0）：`AT-ui8` 隔离宿主只读事件证明作者明确选中section name.tex后，切回审核页活动编辑器变为空，按钮读取仍为空；原修复入口因此无法取得目标。审核页位置修复和块重关联现使用作者上次明确选择的仍打开源编辑器及选区，保留项目、内容、版本、脏缓冲和确认边界；目标关闭、切换或预览期间变化不写入。

宿主非性能整组`AT-fix-check2` 71通过1失败，`check3/4/5`单项同失败；完整源码基线副本`AT-fix-baseline2`也同失败（其cwd/堆栈指向baseline1副本；baseline1最初缺package装配失败）。`AT-fix-trace1`实际观测夹具运行时watch scope仍为旧reply.tex，测试却人为传入sidecar owner；真实发现入口会拒绝同时存在两种owner。现让该测试从一开始建立唯一sidecar并按真实启动同步，比较本次保存后的调用序列，仍核同步、v2和待审；产品同步逻辑未改。首次`AT-fix-check6`因启动同步也在调用记录中、旧断言取首个同步而失败；限定本次保存后序列，`check7`该完整用例exit 0、`check9`受影响宿主非性能72项exit 0。原首败、argv及日志保留，未运行性能用例。

`AT-ui9`完成实际编辑移动及重关联预览，但系统原生确认框不在CDP主截图；为有序结束私有宿主，首次向该私有窗口发关闭消息因线程桌面不匹配exit 1，切至其私有线程桌面后关闭成功，未确认关联。`AT-ui10`用专属profile的自定义对话框实际完成移动、选择源、预览确认、接收正文3、按原编号本地确定返修a并接收，真实隔离bare两次备份与精简；审核PDF进程两次exit 0，私有URI桥正向定位成功，前后画布逐图实看，展示子文件候选及接收后的正文和公式。AI为本地确定夹具，GitHub资格为本地桩，非系统URI分发。host/observer为0但Default前中后HWND为15991058/15991058/2885966，outer exit 1，因此该轮不能签完整私有界面验收；当前修复随后补充了目标页签所属列校验，最终源码仍须重新验收。全部步骤截图及原日志留对应AT目录。

AT界面验收未完成：`AT-ui2` 私有Development宿主实际鼠标拒绝被正文阻断的回复a，正文2仍待审且问题未关闭；host/observer/outer均exit 0，Default前三后HWND均12060640，宿主不在Default，三张截图逐一实看。使用CDP键鼠事件、本地Git资格桩和私有URI桥，不代表系统URI或实网AI验证。`AT-ui1` 观察器变量错误exit 1；`AT-ui3` 切页后观察器上下文失效exit 1；`AT-ui4` 观察器文件名错误且Default前后变化，exit 1；`AT-ui5` 选择器匹配多个编辑器，observer/outer exit 1；均保留原始记录。

`AT-ui6` 私有宿主中实际编辑并保存，将完整块从main.tex移动到带空格的section name.tex；审核页正确提示原位置待核对，但点击修复/重关联仍提示先打开源文件，分栏保留并聚焦目标后再次点击仍受阻。详见step-12/13/16/19/20及截图；尚未完成关联、接收、真实备份和PDF组合。host/observer/outer均exit 0仅表示测试宿主正常结束，Default前三后HWND均15991058，宿主不在Default；页面阻断已报总控裁定。相关初始截图、每步、退出及环境见`D:/latex-writing-checks/review-pdf-insertion-20261201/AT-ui6`，不将宿主退出冒称业务通过。

AT5：按TOML完整值边界更新受管理配置并保留注释及其他服务；工具/配方按name合并并报告保留的冲突，显式替换沿原路径；ChkTeX命令和参数成对恢复，任一侧后来修改时共同保留。`AT5-check2` 两项真实exit 0，`AT5-node3` 配置整组十项真实exit 0；首次 `AT5-node1` 未设置既有夹具所需LOCAL_LATEX_GIT而一项exit 1，`AT5-node2` 补设后十项exit 0；原始日志均保留。专属profile真实界面组合尚待验收。

AT4：共用字面include路径解析识别外层双引号及空格，角色结构与审核PDF图共用；动态宏与注释仍不推测。`AT4-check1` 四项exit 0；`AT4-pdf1` 真实隔离角色确认、含空格子文件候选、主审核PDF编译与导航目标检查exit 0，保留prune桩。PDF画布、双向定位及接收后正式PDF的一致性仍待真实界面组合验收，未冒称已通过。

AT3：审核单元判定忽略独立TeX注释行、保留真实空行区分段落，并支持完整alignat/flalign；章节选择复用活动标题解析和精确终点。`AT3-check1` 五项exit 0，覆盖准备、提出、返修、原文编辑及真实多段/混公式负例、LF/CRLF章节；`AT3-compile1` 实际pdflatex及审核单元准备exit 0，`AT3-mcp1` 实际接口取回并使用含注释原章节选择器exit 0。真实私有桌面公式候选与定位仍待组合验收。原audit2编译后拒绝证据不改签。

AT2：唯一移动块显式关联后，仅将能以块快照和精确范围在新位置定位的已接收记录关联到当前位置；接收新项继续使用已有精确范围继任链，其他范围保留。`AT2-check1` 首例因夹具移动时Python通用换行转换破坏块快照而exit 1；按原字节保留移动后 `AT2-check2` 三项exit 0，`AT2-check3` 五项exit 0，含不同选区、原回复重新适配、已精简accepted_fact、移动及同文件恢复。精简检查使用本地Git凭据桩，实际隔离bare/PDF及真实UI组合待本阶段后验；所有日志与FakeHost、专属根和私有端点证明保留。

AT1补验：`AT1-node7` 首次校正夹具时误写提示文案匹配，真实exit 1；按实际“没有下一活跃项”修正后，`AT1-node8` 工作台整组68项真实exit 0。`AT1-check2` 真实exit 0，覆盖三种不可接收回复的明确拒绝及接收保护；`AT1-node2` 两项真实exit 0。日志、argv、cwd与隔离证明见对应目录。

AT实施：总控批准十项、五个功能批次及组合验收；当前执行者 `local/01a2332f-0d6d-7823-8659-241b256c7e84`，独占产品、测试、隔离界面/PDF/备份、execution和批次Git租约。起点 `b313e92ed92a43466c74cbc6a3b79139238367b7`，plan/index为总控已批准支持差异，随AT1提交。最终审核返修0；审核通过前不发行安装。原AT红例不改签。

AT1首次检查 `AT1-check1` 因测试名称误写exit 1；`AT1-check2` 实际MCP阻断回复拒绝及接收保护通过。`AT1-node3` 整组67/68通过、exit 1，基线副本 `AT1-node6` 同一a≠2断言失败，另有缺依赖失败；`AT1-node4/5` 亦为基线副本缺依赖失败。总控核明长用例中2在已接收a之前，原断言错误要求绕回，授权校正夹具并继续保留尾项和草稿恢复检查。两次误认补丁落盘不一致，经总控只读核原始rollout行4609/4612（call_2075d42ca9b7435a847d1b55033f6e4a）及4818/4821（call_5d22c36225464bd08080823aef955ed9）确认实际请求与文件一致；行4825/4827失败补丁未写入，未证实其他写入者。所有原日志保留。

AT扩展检查按用户“继续查，查够10个”完成，原I1/I2加I3–I10共十项；五批新草案取代此前两批，仍待审核，无产品/仓库测试/版本修改。新增分别为注释行造成假段落、完整alignat/flalign单元被拒、带引号input图漏文件、受管理MCP多行args更新失败、初次导入重名编译工具、恢复ChkTeX配置后path/args错配、接口返回的带注释章节选择器仍被拒、旧项目finish消息被派到新项目备份入口。没有把最后一项说成已真实误提交；备份service为记录参数的本地桩，原后续作者确认仍存在。

原证据`AT-audit2`：python-probes、setup-probes、section-probe、finish-probe、section-exact、unit-compile六个外层runner真实exit1，argv/cwd/完整stdout/stderr/JSON原结果保留。前三类输入调用实际源码函数，section两次及exact走Server.message；finish走实际createWorkbench.show/receive。unit-compile内真实pdflatex exit0，amsmath公式、注释自然段、带引号空格文件和带注释标题均有效，fls确认子文件实际包含；随后实际prepare_block拒绝注释段及两公式且state未变。setup整体停在重复工具assert，恢复错配已由同次实际restore输出确认，第二条assert未执行；首次section重试使用LF而源为CRLF存在混杂，独立section-exact直接使用接口回传的原始CRLF选择器仍拒绝，排除该混杂。所有实际Python业务child正向FakeHost、各自AT专属根及非默认私有endpoint；未接真实宿主/活动MCP、未发网络AI、未做真实UI/备份，不删除/清缓存或动全局配置/真实论文。三docs本批集中同步。

AT只读检查完成、计划待审核：基线`3ac6a0177e5012de845b181785ceee0543f59743`、源码0.9.87，fetch后HEAD==origin/master且clean；总控自行检查，Terra空闲，未改产品/仓库测试/版本。确认AT-I1不可接收的回复也无法拒绝、AT-I2块跨文件重新关联遗漏接受记录而阻断原回复返修。完整根因、两批计划及真实界面组合验收见plan顶部AT；未实施、发行安装。

AT原证据`D:/latex-writing-checks/review-pdf-insertion-20261201/AT-audit1`：backend.py实际Server.call('reject_options')在正文待审、接受依据变化、问题失配三状态均拒绝且state/源码不变；Review链完成块main→section重新关联、正文3定位/接收，旧正文2仍为blocker。frontend.cjs运行客户端buttons确认拒绝禁用；check-result.cjs精确断言blockers=['2']；rework-after-move.py实际propose原a因2拒绝。四次真实exit1及完整日志/argv/cwd保留，均为红例；backend最终ready断言过宽，后续精确断言只针对错误blocker，正常需适配未列缺陷。Python业务child正向FakeHost、AT专属根/私有endpoint证明；未调用真实宿主。隔离Server源码0.9.87，不推断用户活动MCP版本，无本轮UI/编译/备份/网络AI验收。

本轮只读搜索曾因猜测不存在文件、Windows通配路径报错；vendor排除模式一次不充分，个别批量读取截断后按必要片段补读。首次三docs补丁因索引上下文多写“API”导致匹配失败，未写入，改用精确标题锚点重新应用。这些是工具操作失败，不作产品缺陷或验证通过。原失败/截图保留，不删除、清缓存或改真实稿件/全局配置/SKILL，未重载重启。三docs集中同步，仅为检查计划，不冒充实现。

AS总控交付核签通过：`controller-as-release-meta.py`实际exit0，核当前源码bad3444、远端附注tag对象/目标/注释、正式API恰三附件digest与本地包及SHA256SUMS、实际manifest/extensions.json的0.9.87/source=vsix/pinned。证据`D:/latex-writing-checks/review-pdf-insertion-20261201/controller-as-release-meta.json`及同前缀原命令日志；复用实际唯一构建/同包安装exit0和版本/MCP两项/发行工具十三项结果，不重建、不重装、不包后冒烟。首次只读回读误写verify/verified.json而实际文件为verify/result.json，原Get-Content错误留聊天工具输出，改读后核签通过，不计产品故障。plan/index及本执行尾集中同步结案；执行返修1，全部租约归还，无在途，真实稿件/候选未触，未重载或重启，用户活动宿主/MCP加载未知。以下“待核签”保留为当时执行交包事实，不是现待办。

AS发行安装（待总控独立核签）：0.9.87源码提交 `bad3444dd656ab40d55ea9b802108e2187e7ce9a` 已普通push/fetch核HEAD==origin/master且当时clean；唯一构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.87/` 中VSIX SHA256 `21d26b6876bc66957a8e1149b89e92a98e1de7ceb73e4ae7b2a3c6c7d6fd2fab`、源码包 `dfe2b9634295fdd85122c975c66538fc92c30676607efe37ec580c98a84b89aa`、SHA256SUMS `6c958cdac0e933a196b7a3fe3df53b426f84af3fbc23e5c30d85db2d2bdc83de`。本地及远端附注tag对象 `a5a0c072420b8769a054fbed18be2682b2ede6d6` 指向该源码，注释含SOURCE-COMMIT及双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.87) 非草稿、非预发行，恰三附件API摘要与本地一致。同一VSIX无force安装exit 0，CLI、实际manifest与extensions.json登记确认 `local-research.latex-writing-tools` 0.9.87、source=vsix、pinned；Node DEP0169警告保留。实际argv、cwd、环境、输出及退出码在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AS-delivery-*`。未重载重启，活动宿主与MCP加载未知；未做包后冒烟。本发行尾记录留总控集中结案。

AS发行准备：AS1–AS6、AS-I7及R1已获总控最终审核通过，执行返修1。预核0.9.87本地产物目录及本地、远端标签均不存在，远端master为104183f26bc9b33e85b6b69174e2dd76c214709b；正式Release API按预期404、实际exit 1，原日志 `D:/latex-writing-checks/review-pdf-insertion-20261201/AS-delivery-preflight`。复用已通过功能/UI及R1证据，本批按原授权发行并安装同一包，不重载重启。

`AS-delivery-checks` 版本、MCP指南及运行资源与源码测试入口闭包核对通过，含writing-guide.md、collaboration-guide.md及document_roles.literal_includes；隔离MCP两项与发行工具十三项均实际exit 0。实际Python child各自证明FakeHost、AS专属根和非默认私有endpoint，stdio登记与CLI project限定夹具根；完整argv、cwd、环境、日志和真实退出码保留在该目录。

AS最终审核R1返修（执行返修1，待总控复审）：总控原始 `controller-as-role-link1` 实际exit 1，先关联旧背景再确认新位置角色时旧位置角色被改，原始日志与结果不改签。现在角色确认始终写当前project_roles；旧共享paper_roles保留为无本地记录位置的读取基准，已有版本及owner保护不变，共享背景身份与revision不变。`AS-R1-probe1` 按原实际scan/save/link步骤在独立根复现，修后exit 0，旧角色及源位置不变、两位置均confirmed且背景相同。`AS-R1-check1` 八项exit 0，覆盖先角色后关联、先关联后确认、两位置分别更新、从实际角色确认构造的旧共享paper_roles无本地记录后各自保存、背景读取、冲突与旧版本保护；`AS-R1-check2` 实际MCP角色写入口exit 0。各业务child正向FakeHost、专属根和非默认私有endpoint证明及argv/cwd/env/stdout/stderr/真实exit在各目录；未重跑已有效UI或无关功能。

总控指出原 `AS5-writing-example.md` 在面向审稿人的末句混入内部审核过程，首轮行为样例不通过；原文件保留。依据两接口实际返回重新撰写的虚构样例为 `D:/latex-writing-checks/review-pdf-insertion-20261201/AS-R1-example/writing-example.md`，审核状态仅列在审核元信息，回复正文陈述已给事实和章节，不声称待审修改已完成；这是一次人工模型行为样例，待总控人工评阅，接口检查结果与行为质量分别判断。

`AS-ui32` 在私有Development桌面实际选择原背景，随后实际点击“使用现有角色”和“确认加入”，成功生成包含新项目路径和背景读取的助手附件；角色由隔离夹具预先登记为正文及回复信，实际核对与任务确认未代答。为在不切换Default桌面的情况下交互，专属profile使用VS Code自带custom对话框；host/observer/outer均exit 0，Default前中后HWND均12060640，宿主不在Default，五图逐张实看。`AS-ui31` 同样完成实际交互并生成附件，但测试断言误保留旧夹具路径as-ui13导致observer/outer exit 1，五图与原日志保留；32仅修正夹具断言。

AS最终执行补验：`AS-ui26` 在私有Development桌面以鼠标新建首个真实TeX，自动配置完成后通过实际设置编辑器将专属profile从full切换off再切换latex-only，观察到后者重新执行并完成；`AS-ui29` 在独立空代码工作区实际加入含TeX的文件夹、触发配置并保留用户冲突项comments.maxHeight，再移除该文件夹；菜单点击后因焦点仍在菜单，另用同一私有CDP实际Enter完成移除。两次host/observer/outer均exit 0，Default前三后HWND均12060640，宿主不在Default，六图逐张实看。宿主为已激活情形，测试扩展在启动时由夹具激活；LaTeX Workshop为从已安装manifest提取配置声明的本地桩，并非完整扩展。`AS-ui30` 实际桌面失配通知、桌面重启步骤按钮及助手任务附件，三个退出均0、Default三次12060640、三图实看；运行版本归属由隔离桌面失配桩提供，角色及任务确认由夹具代答，通知的完整步骤通过真实DOM读取，截图中通知动画尚未完全展开。未检查用户当前MCP连接或重启任何宿主。

保留首次失败：`AS-ui19` 缺失Workshop依赖导致扩展未激活，host 0、observer 0但未采到ready，外层断言失败；`AS-ui20` 首个TeX触发设置写入但观察器在配置完成前退出，只算触发证据；`AS-ui21` 极简依赖桩缺配置声明，配置未完成、观察器超时exit 1；`AS-ui22/23` 实际配置完成但观察器错误等待设置编辑器，observer/outer exit 1且Default前后变化；`AS-ui24/25` 观察器编辑隔离设置时形成无效JSON，observer/outer exit 1，24的Default前后变化；`AS-ui28` 文件夹移除异步未完成即断言，observer/outer exit 1。原截图及日志不删除不改签；`AS-ui27` 仅为私有选择器观察。`AS-ui15/check-background-verify2.json` 记录独立MCP角色与新旧背景读取实际argv、环境和exit 0。各隔离UI目录有实际进程日志和退出，业务Python child证明FakeHost、隔离根及私有端点；交互不调用实网AI、默认pipe或真实稿件。

AS6功能批 `56159def5efd17888e94f3d53bc92fdd5d36481d` 已普通提交、push及fetch，HEAD与origin/master一致；其接口、场景和写作样例证据见下。UI补验记录留本文件dirty供总控集中结案；AS1–AS6及AS-I7仍待总控最终审核，执行返修0，未版本、打包、发行、安装或重载重启。

AS6写作上下文（进行中，尚待总控审核）：JSON-RPC初始化及不传modules的read_context都可发现当前环境已安装时使用sci-paper-writing、插件receipt不等于本地写作规则；未安装时沿原协议。core及首次任务、所选批注附件按作者要求、用途、已确认角色、位置、版本、问题和依赖区分写作、讨论、诊断与决定，读取正文不自动授权修改；共享回复附件补充实际cards完整response_readiness及阶段，不放宽后端保存边界。`AS6-interface3` 实际独立stdio JSON-RPC初始化、read_context和core/writing/response/feedback及receipt去重exit 0，完整请求/返回见response.json；隔离服务源码为仓库`src/mcp_server.py`，serverInfo/plugin_version为0.9.86，测试源码基于HEAD `29f2d27b17582f8b8333c3893ac6c52d21ad8f40`加本批工作区改动。不能据相同版本数字推断用户活动MCP包含新源码，活动连接未探测。空专属CODEX_HOME和接口实现不要求安装skill，不等于已在无全局skill的另一台机器实测。

`AS6-scenarios` 在独立虚构项目实际Server.message调用，比较同位置scopes与关联正文/回复ids读取；正文3/4待接收时回复原编号返修实际拒绝并保持状态，读取discussion批注不写，正文接收后原回复呈现需适配且blockers为空，实际rework_options按原a保存成功；保留完整结果与隔离proof。`AS6-check4` 七项Python接口及七项Node实际助手、所选批注消息链exit 0；测试校验上下文与调用，不把提示或固定文本断言称为模型写作质量。AS5一次人工虚构写作样例继续供总控评阅，不是实网模型测试。`AS-ui15` 实际选择原背景、读取确认的正文/回复角色并生成带新项目路径和read_paper_background的任务附件；角色核对和最终加入确认由本地夹具代答，不能称两次确认真实点击，截图及host/observer/outer为0，Default前中后HWND54986994一致。`AS-ui13/14` 分别等待角色和任务原生确认界面超时、observer/outer exit 1，原结果保留。`AS-ui18` 真实鼠标批量接收3与4、原a返修接收，host/observer/outer均0、Default前中后HWND23464904一致，三图实看；ui16目录仍打开时误点背景关闭导致观察超时，ui17功能完成但Default前后窗口不同，均outer exit 1。此前ui5/8/10/11/12部分后续截图沿用`.png`后缀再追加名称，未遵技能规定的独立`ui-<32位>.png`格式；文件均保留、不删除，ui15/18已改用独立合规名称。

AS-I7组合修正（总控已明确纳入本轮，执行返修仍0）：接收后PDF后台构建实际成功且请求世代与会话仍有效时，向同一接收项及同文档关联项报告最新；失败、被取代和旧批次不冒报成功。`AS-I7-check1` 五项消息链及队列回归exit 0，含无活跃候选成功、真实失败提示、请求合并和新批次隔离。`AS-ui12` 用独立CRLF样例及真实隔离MCP、实际鼠标定位/接收、真实bare Git备份精简和已有PDF更新，host/observer/outer均exit 0，Default前中后HWND2885966一致且宿主不在Default；进程成功后实际页面pdfStatus变为最新且旧失败提示消失，两图`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-8deaecde1d304d468cc2768a161c7f4e.png`及同前缀`.accepted.png`已实看（状态位于折叠菜单底部，截图未露出；状态断言来自真实webview）。`AS-ui11` 功能与host/observer为0，但Default前后HWND不同、outer exit 1，原图实看保留，不作为完整验收。此前ui8/9原结果不改签。

`AS-ui10` 私有Development桌面实际打开背景并选择原项目，真实link返回原虚构背景和revision 1；host/observer/outer均exit 0，三截图`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-c9a8915a8f3f4f1f93ed12c71967095a.png`及同前缀`.source.png`、`.linked.png`已实看。独立MCP读取新位置及旧背景一致、角色登记状态confirmed，exit 0；该夹具将两TeX文件角色都确认为other，仅证明角色登记后链接，不代表正文/回复角色及助手全流程通过。MCP客户端归属为本地桩，未接实网或默认pipe。

AS组合验收进行中：`AS-ui5` 私有Development桌面实际鼠标先后接收共享回复关联正文3、4，阻断阶段准备正文附件包含4，随后原回复a在未适配时接收按钮禁用，本地确定夹具按原编号返修后作者接收；host/observer/outer均exit 0，Default前中后HWND均2885966，宿主不在Default。三张截图在`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-19cb55c672e24450a422864877ae5fa6.png`及同前缀`.stale.png`、`.accepted.png`，均已实看。`AS-ui1/3` 观察器过早读取current变量失败，`AS-ui4` 正文协调期间点击按钮失败，均exit 1；`AS-ui2` 二次点击成功生成附件，但默认前台前后不同、outer exit 1，不能作为完整验收通过。未将夹具交接称为实网AI。

`AS-ui8` 独立CRLF样例经真实隔离MCP rework_options保存三方案跨行精确映射，界面实际鼠标定位的高亮文本与保存范围一致；作者接收后真实隔离bare Git备份/精简1、PDF第3进程exit 0，host/observer/outer均exit 0，Default前中后HWND2885966一致且宿主不在Default。截图`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-51d1bf7edc414291820149ed0a5b798c.png`及同前缀`.accepted.png`均已实看；后者仍显示此前排队PDF请求的旧版失败提示。`AS-ui9` 进一步等候界面显示最新状态60秒超时，observer/outer exit 1，虽第3 PDF进程exit 0且shown_ids为空，不能称页面状态通过；已向总控说明并请求判断现存PDF状态消费者是否纳入本轮。`AS-ui6` 首次MCP夹具未先确认文件角色exit 1；`AS-ui7` 观察器期望LF而实际高亮正确保留CRLF，断言错误exit 1；均原样保留。PDF viewer系统URI仍为私有pipe替身，备份仅本地bare并使用明确GitHub资格桩，不称实网AI或系统URI通过。

AS5（总控审核待完成）：回复指导区分审核草稿与面向审稿人的有依据说明，只有实际完成修改才称完成；intent按当前位置保留当前有效决定与证据，正文和回复各自写目标。接口检查：`AS5-interface/call.py` 实际调用 get_instructions(response) 与 read_context(response)，返回全文保存在 `AS5-interface/response.json`，两入口exit 0；`AS5-interface-test` 对应MCP测试exit 0。首次执行测试时误写测试函数名，unittest加载失败exit 1，保留 `AS5-interface/test.*`，更正后通过；另一次工具调用语法错误未执行命令。写作行为单次人工样例位于 `D:/latex-writing-checks/review-pdf-insertion-20261201/AS5-writing-example.md`，基于实际返回指导及无关虚构事实，由本执行模型写出正文和回复各自intent与草稿；非自动语义评测或真实论文候选，供总控人工评阅。无新增存储字段或自动评分。

AS4（AS5及总控审核待完成）：首个真实TeX、新增或移除工作区目录、配置方案切换接入原串行自动配置；排除生成目录并保留用户设置。MCP失配任务附件区分桌面与VS Code连接，未知版本提示按首次调用核验。`AS4-check1` 八项配置测试exit 0，`AS4-check2` 四种连接状态的隔离任务附件exit 0；使用内存配置及本地连接桩，实际参数和日志在相应目录。误将check2相同runner运行两次，第二次覆盖该目录同名日志与夹具；两次实际exit均为0，不能把覆盖前日志称为保留。真实私有界面仍待组合验收，不操作用户配置或窗口。

AS3（AS4及总控审核待完成）：用户明确选择原背景后，允许仅有角色登记且背景revision 0/空条目的目标关联；非空背景及不同角色仍阻止覆盖，已关联同一背景按当前版本可重复确认。为保留两个位置各自确认的角色而不改写原位置，角色登记支持项目位置级记录，仍共用同一论文背景身份；角色冲突须经既有确认流程核对。来源列表排除当前自身。`AS3-check1` 真实角色scan/save及原背景关联红例修后exit 0；`AS3-check4/5` 五项角色/背景回归及新位置MCP读取exit 0。`AS3-check2/3` 首次暴露旧非空目标错误顺序及同一关联重复确认处理差异，调整后通过，原日志保留。业务child自核FakeHost、AS3根和私有endpoint，argv/cwd/env及完整日志在对应目录；界面及助手组合待最终验收。

AS2（后续批及总控审核待完成）：多行返修先在请求原始候选上精确核对批注映射，再随CRLF保存转换范围及引用；真实失配仍拒绝，原批注身份保留。`AS2-check1` 原红例LF/CRLF均成功；`AS2-check3` 五项隔离MCP和后端用例exit 0，覆盖中文、非BMP、三方案跨行映射、错误范围、read_context及既有批注历史，真实argv/cwd/env/log和每子进程隔离证明在对应目录。`AS2-check2` 首次测试夹具将既有CRLF再次转换成CRCRLF导致角色块解析失败，exit 1；修正夹具换行后check3通过，原日志保留。作者接收、UI与备份组合留最终验收。

AS1（后续批及总控审核待完成，执行返修0）：现任唯一执行 local/01a2332f-0d6d-7823-8659-241b256c7e84，独占产品、测试、隔离UI/PDF/备份、execution及本批Git租约；总控 local/01a232d7-8003-7a51-a519-c2c6b086a0e2 独占plan/index和最终审核。共享回复有其他正文阻断时，单项与批量自动推进停留问题阶段并引导正文返修；已无正文阻断但待审回复需适配时，阶段页可查看原回复或按原编号准备返修，完整页、目录及助手承接同一动作，接收限制未改变。`AS1-check1` 消费总控原真实cards的阶段消息链和单项/批量红例修后exit 0；`AS1-check3` 工作台及宿主受影响测试exit 0，实际argv/cwd/env和日志保留。`AS1-check1` 首次宿主测试未设置隔离根，10项夹具启动失败exit 1；`AS1-check2/3` 设置专属根后通过，原失败保留。真实UI和组合链留四批后验收；不触真实论文或发行。

曾误判并发写入并暂停；总控只读核对本执行turn原始工具记录，三处变更均来自本执行者，未发现另一执行者，恢复唯一租约。`AS1-check4` 新增阶段返修动作定向检查exit 0。

AS只读检查完成，待用户审核计划，未批准实施。基线0d2db07916e40659f8f19a781397594ae5cf2a63，fetch后HEAD==origin/master、原工作区clean，产品0.9.86；现任总控自行检查，唯一Terra继续冻结空闲。确认6项：接收后自动推进遗漏共享回复完整前置；待审回复需适配时阶段页无可用继续入口；CRLF转换先于fulfillment范围校验导致有效请求拒绝；桌面MCP失配附件误指VSCode重载；激活后首个TeX/新增论文目录未触发自动配置；角色确认创建空背景alias后显式关联原背景被拒。按回复流程、精确适配、资料关联、配置与MCP指引四批合并，完整方案及组合验收在plan顶部AS。无产品源码修改、实现/发行任务派发或新版本操作。

原证据D:/latex-writing-checks/review-pdf-insertion-20261201/AS-audit1：frontend实际消息链及助手附件exit1；backend实际LF成功/CRLF拒绝exit1；backend-flow-attempt2实际共享正文/回复状态场景exit0；frontend-phase-setup消费真实cards及实际阶段draw/setup激活，确认阶段无出口与事件未接exit1；backend-background实际角色确认→空背景→link拒绝exit1。exit1表示检查发现缺口，不是修后通过。各run.json保留argv/cwd/真实exit及完整stdout/stderr；backend-flow首次脚本路径参数组合错exit2保留，第二次路径修正正常，未改签。只读rg不存在文件/无效通配路径失败留聊天原输出，不计产品问题。各实际Python业务child正向证明FakeHostSession、AS隔离根及私有非默认endpoint；前端为消息链/VM和内存配置，未进行真实UI、实网AI、TeX编译、真实备份或MCP服务验收。

已按公开入口、读写与候选/批注/问题状态、项目/资料、配置、PDF/定位、备份/新批次/导出消费者横向核对；仍适用AR证据复用，不冒称全仓逐行或全部可能问题穷尽。源码未变；真实论文/state与宿主登记只读，无默认pipe、用户窗口/Default操作、全局设置/SKILL/TeX写入、删除/清缓存、重载重启或性能测试。三docs本轮集中登记为待审核，不能沿用旧AR批准替代AS批准。

总控AR交付核对结案：实核本地/远端附注tag对象aac29ac72096f9bea60ee93da3221b1705ff17bc、源码目标86785ebfa297ab6084e5d396e7cb8b2d65a92cfc及注释SOURCE-COMMIT/双包SHA；controller-ar-release-meta.py实际读取正式Release API，非草稿/非预发行、恰三附件digest逐一等于本地SHA256，SHA256SUMS内容和实际manifest/extensions.json登记local-research.latex-writing-tools 0.9.86/source=vsix/pinned核对通过，exit0。原API/Git argv/cwd/日志/真实退出及结果见D:/latex-writing-checks/review-pdf-insertion-20261201/controller-ar-meta-*、controller-ar-release-meta.json，原发行检查/唯一构建/同包安装exit0及Node DEP0169警告保留AR-delivery-*。五批总控已集中审核最终diff/必要消费者及有效完整流程、真实界面与TeX编译证据，执行返修0，原失败及桩限制保留；无重复功能/UI/性能或包后烟。真实论文/state未改，未重载重启、活动宿主加载未知。原执行自然接替后归档，新执行local/01a2332f-0d6d-7823-8659-241b256c7e84已交回全部租约、无在途；三docs集中提交同步结案。

AR发行安装（待总控独立核签）：0.9.86源码提交 `86785ebfa297ab6084e5d396e7cb8b2d65a92cfc` 已普通push/fetch核HEAD==origin/master且clean；唯一构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.86/` 中VSIX SHA256 `a727286d37af791be3c1d714cdee02436563c0d276d9060f7125808d13ad9fac`、源码包 `9f47e7f58c1c7c98ef9a7d41f1809b4965835741ce783db2d483e5354a40d346`、SHA256SUMS `b2783738974caf02c30078bd6558f40547856e9d48dec318d63267a8bef8f515`。本地及远端附注tag对象 `aac29ac72096f9bea60ee93da3221b1705ff17bc` 指向该源码，注释含SOURCE-COMMIT及双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.86) 非草稿、非预发行，恰三附件API摘要与本地一致。同一VSIX无force安装exit 0，CLI、实际manifest和登记确认 `local-research.latex-writing-tools` 0.9.86、source=vsix、pinned；Node DEP0169警告保留。实际argv/cwd/env/stdout/stderr/退出与元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AR-delivery-*`。未重载或重启，活动宿主加载未知；未做包后冒烟。发行尾记录留总控集中结案。

AR发行准备：AR1–AR5总控最终审核通过，执行返修0；现任唯一执行角色 local/01a2332f-0d6d-7823-8659-241b256c7e84，旧执行角色已停写、释放租约并归档。发行预核0.9.86目标目录及本地、远端标签均不存在，远端master为02400a5e2ddd25c8c655ef102c206082d9b00220；Release API按预期404、实际exit 1，原记录在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AR-delivery-preflight`。复用已审核功能及界面证据，按授权发行同包安装，不重载或重启。

`AR-delivery-checks` 版本、MCP、运行资源及源码测试入口闭包核对通过，含审核PDF依赖 `document_roles.literal_includes`；隔离MCP两项及发行工具十三项实际exit 0。业务Python实际子进程验证FakeHost、AR专属根和私有endpoint，stdio registrations与CLI project限根；argv、cwd、环境、日志、退出与child-proof保留同目录。

AR5（五批待总控统一审核，执行返修0）：精简后的已接收项用保存事实及原锚点校验后刷新PDF；错误版本或正文变化明确拒绝并保留旧PDF。关联按repo、owner、session、编号隔离，新批同编号不继承旧文档，旧PDF及手动打开保留。`AR5-check5` 实际latexmk验证精简后待审候选及错误版本/正文变化保护，检查点元数据为桩；`AR5-backup1` 真实隔离bare Git备份、精简及编译exit 0；`AR5-node5` 两项排队及批次隔离exit 0。清理为无操作桩，GitHub资格为本地桩。

整链联验又发现共享回复Q1/Q2中仅Q2的旧正文被新正文替代时，原逻辑错误要求新正文同时关联Q1，误阻旧编号；现按该旧正文实际关联的问题判断继承，不猜无关联的前置。`AR5-shared1` 实际后端覆盖正文3接收、原回复a按现稿返修接收及两问题就绪exit 0，`AR5-mcp1` 两项受影响MCP消费者exit 0。`AR-ui22` 实际鼠标及本地确定返修夹具复现并完成此链，截图 `ui-426239c8dd714358ba465a1c25103ad1.png`、`ui-fc62f66c2e1d470c9571c9f981a2b6bd.png`、`ui-7dac9382dd614f9a8719ac95925974de.png` 已实看；用户自行发送AI未发生。

`AR-ui31` 同一正常Development私有未切桌面实际点击：先有PDF、再次更新时隔离门控占队、接收1、真实bare备份精简1、释放门控后实际编译并只显示待审2；明确新批复用1前定位提示无关联，再生成paper.tex的PDF、定位及接收后自动更新paper.tex，原main PDF仍存在。第二次更新由额外私有CDP实际鼠标补点，原命令输出保留；新批候选由本地确定夹具生成。两次实际备份commit及五次PDF实参在该目录；`AR5-render/main-1.png`、`paper-1.png` 原生渲染逐张实看。PDF定位为保护Default桌面而将URI传递定向到专用私有pipe，实际SyncTeX、viewer回调和Workshop定位执行；未测试系统级外部URI路由。`AR-ui21` 实际点击生成含import子文件候选PDF并定位，画布截图 `ui-67896ae49be44d67b5378d591125804f.png` 已实看，使用相同私有URI路由桩和局部import.sty，非全局安装。

其他正常Development私有桌面鼠标界面：`AR-ui18` 唯一显式A接收；`AR-ui23` 保存问题原文变化后完整页显示失配且无效例外隐藏；`AR-ui24` 依赖变化提示；`AR-ui26` 项目B→A切换，截图逐张实看；对应 `done.json` 保存精确路径。以上最终UI的host/observer/outer实际exit 0、Default前中后HWND 2885966一致、宿主不在Default且结束，Python业务child通过独占根/FakeHost/非默认endpoint及明确-B -X utf8。截图 `AR-ui31` 第三张在PDF画布加载前拍下，仅作窗口证据，内容另见上述原生渲染和AR-ui21，不冒称画布已显示。

原失败均保留：`AR5-check1` 隔离根断言错误、check2夹具缺方法、check3错误转换无块旧记录，node1/3测试断言/夹具失配；修正后check5/node5通过。早期AR-ui2/4/5/8/9/12等实际以python和PYTHONDONTWRITEBYTECODE运行但未显式传-B，不作为最终合规覆盖，已由上述最终UI补验。ui1少方案理由、ui3错误容器超时、ui7构造路径错误、ui10问题引文夹具失配、ui11工作区启动脚本未替换、ui13未打开PDF菜单且未显式-B、ui16私有定位桥未回调（人工写入失败标记令夹具退出）、ui25观察器执行上下文失效、ui28切批后旧上下文失效、ui29/30菜单未正确打开导致选择器超时，原结果均保留且不改签；两次PowerShell构造命令解析失败未执行操作。ui14/15用于PDF菜单诊断，ui17初次截图画布尚未加载，ui21按画布就绪实看。截图及日志均不删除；不触真实论文、默认pipe、实网AI、全局TeX或重载。

AR4（AR5及总控审核待完成）：审核PDF复用角色识别的字面包含解析，支持import/subimport、无括号input和嵌套相对路径，跳过注释及verbatim；普通input/include/subfile保持。`AR4-check4` 图解析、主文档和三子文件四候选（子文件比较A/B/C）、独立回复边界及正式源码编译四项exit 0；实际SyncTeX定位嵌套子文件第1页。`AR4-check6` 回复主文件import子文件候选实际编译与导航exit 0。主文档及回复PDF原生页面 `D:/latex-writing-checks/review-pdf-insertion-20261201/AR4-render2/page-1.png`、`AR4-render3/page-1.png` 已实看，前者四项及A/B/C可见、后者原文与新增可见；不称已在VS Code点击定位，完整界面另验。

首败保留：`AR4-check1` 夹具未将子文件登记到批次，exit 1；check2实际latexmk exit 12，TinyTeX缺import.sty；按CTAN公开版本6.2原文件仅下载至 `D:/latex-writing-checks/review-pdf-insertion-20261201/AR4-test-dependency/import.sty`，通过子进程TEXINPUTS使用，不安装全局TeX，check3/4通过。check5回复夹具未先准备稳定块exit 1，check6修正夹具通过。一次只读搜索误在C盘范围搜索导致权限提示，已中止，未改文件。实际Python子进程正向核FakeHost、AR4根及非默认endpoint，argv/cwd/env/stdout/stderr/exit、原编译日志和渲染记录保留AR4-*；清理使用无操作桩，不碰真稿。

AR3（AR4–AR5及总控审核待完成）：问题自身阶段与待审共享回复的完整前置分别展示；共享回复关联另一问题尚有待接收正文时，显示关联问题及阻断编号，助手和阶段页准备入口导向正文返修，按精确阻断编号读取，不生成回复返修附件；问题页打开候选和自动导航跳过未就绪回复。后端原审核/返修保护不放宽，正文完成后按原编号准备待审回复。`AR3-check1` 三项工作台与三项宿主exit 0，覆盖Q1自身就绪而共享回复等待Q2正文3、准备内容与编号、完成后原回复返修、页面提示及原导航；`AR3-check2` 两项实际MCP/后端exit 0，覆盖正文决策、现有回复重适配、拒绝和作者例外。Python child正向核FakeHost、AR3根、私有endpoint。argv/cwd/env/stdout/stderr/exit和proof保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AR3-*`；真实UI按整阶段组合验收，不触真稿或发行。

AR2（AR3–AR5及总控审核待完成）：显式切项目先经既有草稿许可，再关闭旧页作用域并将工作台、列表、目录切到新项目；无新候选时展示对应问题或停用旧页。关闭项目后的旧客户端消息不再复活旧内容，保留原草稿保护。页面批注交接和备份状态/重试使用页面repo/owner，而非活动编辑器或全局项目。`AR2-check3` 工作台一项和宿主三项exit 0，覆盖A/B同编号、切换/取消、旧项目移除、页面附件read_context项目、重试目标及原项目选择；UI待整阶段组合。`AR2-check2` 发现切换时过早关闭ready导致新卡内容未推送，修正后check3通过；check1是该修正前通过的早期结果，原日志保留。真实argv/cwd/env/stdout/stderr/exit在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AR2-*`，不触真稿或发行。

AR1（AR2–AR5及总控最终审核待完成，执行返修0）：现任唯一执行角色 local/01a22f9c-226b-7691-9b11-803ad714e3c8，独占产品、测试、隔离PDF/UI/备份、execution与Git租约；总控 local/01a232d7-8003-7a51-a519-c2c6b086a0e2。已批准五批连续实施，不提前发行。唯一显式方案的源码接收准确传A，旧单候选保留无option契约；完整审核页关联问题失配隐藏无效例外，正文被拒且问题有效时保留；依赖需复核和关联编号传至工作台、目录、问题卡及所选批注交接，同版本更新不丢草稿，接收不自动解除复核。

`AR1-check1` 两项实际后端（单方案与旧契约、A→B→C变化/返修/再变及独立项）、两项工作台和三项宿主定向exit 0；业务Python实际child正向FakeHost、AR1根和私有endpoint。实际argv/cwd/env/stdout/stderr/exit及proof保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AR1-check1`；总控 `AR-audit1` 原红例和首败保留。真实界面按整阶段组合验收，不将本批消息链冒称界面验证；不触真实论文、默认pipe或发行。


AR只读检查完成，方案待审，未实施：现任总控local/01a232d7-8003-7a51-a519-c2c6b086a0e2已按caveman核gpt-6.1-sol/high、match/continue，旧总控交权完成后已归档；唯一Terra保持冻结空闲，未派新任务。基线HEAD及本地origin/master均f36c86003b56b311d577dbb2dcffcf376261e8e9，本轮未fetch远端，产品未改。完整范围、8项已证问题及5功能批/统一验收见plan的AR节，不以当前检查授权产品修复或发行。

证据在D:/latex-writing-checks/review-pdf-insertion-20261201/AR-audit1。frontend/backend与frontend2/backend2均实际exit1；frontend3亦exit1，补证完整宿主新批接收读取旧持久PDF关联、A页批注交接随B编辑器取项目。结果JSON、脚本、原stdout/stderr/argv/cwd/真实退出均保留。后端实际child正向核FakeHostSession/AR专属根/非默认私有endpoint；I1后端真实Conflict与前端漏--option对应，前端TypeError仅夹具副作用。I4证needs-recheck缺少页面呈现，不将仍允许作者接收当新增禁令依据。I5共享回复readiness=false而单问题阶段/助手按true准备返修；I6角色图与PDF图在import/subimport/无括号input不一致，未实编。I7实际compact和_render报KeyError source_match，Git确认元数据为桩，TeX未调用；I8初始函数探针由frontend3完整消息链补证，PDF执行和备份为明确桩。没有本轮UI、真实服务、构建、发行、安装或重载。

检查过程真实失败另保留在工具输出：running_summary初次参数schema不符后已按labels成功更新；safe-delete-paths首次别名路径不存在后改用已列正确技能路径；tools/auto_backup.py、review_pdf_navigation.js等猜测路径不存在，随后按实际src/auto_backup.py、src/pdf_navigation.js读取。上述不是产品失败或新增问题。没有执行文件/目录/对象/截图删除，真实论文/state和宿主登记未改。计划及本条为待审记录，后续随获准完整功能批同步，不另为接替或检查记录做微提交。

总控AQ交付核对结案：实核本地/远端附注tag对象d8ab4ce8a86faa52752e38abe606e9420996b8e9、源码目标8fe3923a2af8dddb9f503180c15c833a05e6ac15及SOURCE-COMMIT/双包SHA；controller-aq-release-meta.py实际读取正式Release API确认非草稿/非预发行、恰三附件digest逐一等于同一本地文件SHA，实际manifest及extensions.json登记local-research.latex-writing-tools 0.9.85/source=vsix/pinned，exit0。原API/argv/cwd/退出及结果见D:/latex-writing-checks/review-pdf-insertion-20261201/controller-aq-release*、controller-aq-meta-run*和controller-aq-tag-meta.json，必要发行检查/唯一构建/同包安装实际exit0与Node DEP0169警告保留AQ-delivery-*。AQ执行返修1，两总控红例、局部/界面首败及返修通过均保留；总控已审最终diff和必要消费者，复用有效后端/MCP、保存刷新、重新准备/精确打开及源码快捷键真实交互，筛选清除与目录修正已核，不重复功能/UI/性能或包后冒烟。真实论文/state/候选批注决定依赖及用户窗口未改，不重载或重启，活动宿主加载未知；全部租约交回、无在途，plan/index/execution集中提交同步结案。

AQ4发行安装（待总控独立核签）：0.9.85唯一构建源码 `8fe3923a2af8dddb9f503180c15c833a05e6ac15` 已普通push/fetch核一致；`AQ-delivery-build` 一次构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.85/` 中VSIX SHA256 `f0b43486173f5df9d32bbe093492fa83fcb444143dc28596c7ddccbf4b21dbc1`、源码包 `3504d8021e6baa10bbfcc9b085fadb9b24dde35d68a5dd1c899b81cbb3087470`、SHA256SUMS `a722d406300356cdb8b6b17e612865f83cf8c83c9ba7ec5c41e83adeb6d5cd1b`。远端附注tag对象 `d8ab4ce8a86faa52752e38abe606e9420996b8e9` 指向该源码，注释含SOURCE-COMMIT及双包SHA；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.85) 非草稿、非预发行，API恰三附件digest与本地一致。同一VSIX无force安装exit 0，CLI、manifest与extensions.json确认 `local-research.latex-writing-tools` 0.9.85、source=vsix、pinned；Node DEP0169警告如实保留。实际argv/cwd/env/stdout/stderr/exit和元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AQ-delivery-*`。未重载或重启，活动宿主是否加载未知；真实论文/state未改，未包后冒烟。发行尾留总控集中结案。

AQ4发行准备：总控统一审核AQ及返修1通过，冻结 `c0f448c5f6cd34d9f27211a57e9e673d3504c496`。`AQ-delivery-preflight` 实核0.9.85本地/远端tag及dist目标不存在、远端master未前移；正式Release API按预期HTTP 404，实际exit 1。`AQ-delivery-checks` 版本/MCP及运行资源和源码测试入口闭包、隔离MCP两项及发行工具十三项均exit 0；每业务Python子进程核FakeHost、AQ根及私有endpoint，stdio registrations和CLI project限根，网络/删除使用既有本地夹具。实际argv/cwd/env/stdout/stderr/exit和child-proof保留对应目录，复用已通过功能/UI，不重跑性能或包后烟。

AQ返修1（待总控复审）：阶段页显示既有搜索、类型和批注筛选，作者显式清除后保留当前问题并打开其活跃候选；暂缓项仍不打开。问题原文失配的目录显示“关联问题待核对”，不提供无效的无需正文修改确认；正文被拒但问题身份有效时原例外入口保留。总控原红例 `controller-aq-phase-filter` 和 `controller-aq-question-directory` exit 1 原样保留。`AQ-R1-node2` 工作台三项与宿主三项均exit 0，覆盖查询/类型/批注、显式清除与当前问题、暂缓、目录两种原因和原可见卡。

`AQ-R1-ui1` 正常Development专属profile/pipe、私有未切桌面实际鼠标设置旧搜索、阶段页看到条件、清除后打开Q2的c；原拒绝a保留，b/c均待审、未自动决定，候选文字由本地夹具生成。`AQ-R1-ui2` 实际保存改变的问题文件，阶段页与目录都显示关联问题待核对，不显示无效例外入口。两次host/observer/outer均exit 0，Default前中后HWND均2885966、宿主不在Default。四图已实看：`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-e21fd1a307ab4d1094422512a6755cfe.png`、`ui-3e9220df84044192bb86a9b2ec82d973.png`、`ui-f75ebcf2b6124676ad9c451ffe53a3be.png`、`ui-a2fb0bd3e6ad44f78b19d80c3bf1d33a.png`，后三图在同一目录。Python业务子进程正向核FakeHost、AQ隔离根和私有endpoint；Codex/自动备份为本地桩。首轮直接命令工作台测试漏先选问题、宿主测试漏设隔离测试根，均exit 1，原工具输出在本聊天；补夹具后node1/2通过。一次UI生成PowerShell命令引号语法错误未执行，原工具输出保留本聊天；改用独立脚本后通过。argv/cwd/env/stdout/stderr/退出保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AQ-R1-*`。不触真实论文/state，不构建发行或重载。

AQ3（三批待总控统一审核，执行返修0）：问题阶段页按当前精确问题及版本打开活跃候选，正文优先；没有适用候选时留在该问题并说明。阶段页无候选身份时，编辑器快捷键按当前源位置选择，普通候选页仍优先当前可见卡。`AQ3-node2` 工作台两项及宿主三项定向exit 0，覆盖问题选择、无关联、正文优先、回复候选及可见卡原规则。原总控 `AQ-audit1` 入口红例与首败保留。

`AQ3-ui2` 正常Development专属profile/pipe、私有未切桌面，实际鼠标拒绝旧回复、选择Q2并准备，本地夹具生成Q1的b与Q2的c，打开并接收c；a仍拒绝、b仍待审。`AQ3-ui4` 同条件以实际鼠标定位源中第二回复，键盘快捷接收c；两次host/observer/outer均exit 0，Default前中后HWND均2885966，宿主不在Default。ui2截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-58642d14e6ef4584a3dbf6dcab428d85.png`、`ui-14c03eeade134eb5869c4a7be7967d7c.png`，ui4截图 `ui-82739acc77a44d9b91df682eef583c1c.png`、`ui-9225aa2e6cbf4581a1fdf0b4e2e776b5.png` 均已实看；后两图位于同一截图目录。Codex附件、候选生成与自动备份为本地桩，不称实际外发或备份；保存后阶段变化另由AQ2-ui3覆盖。业务Python子进程正向核FakeHost、AQ隔离根和私有endpoint。`AQ3-ui1` 功能交互后Default前台发生变化，outer exit 1；`AQ3-ui3` 快捷键时焦点仍在查找框，c保持待审、observer/outer exit 1，ui4改为实际点击源码后通过。真实argv/cwd/env/stdout/stderr/退出及截图保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AQ3-*`，不改签失败；真实论文/state未改，不发行、不重载。

AQ2（AQ3待完成，执行返修0）：问题阶段随已接收正文、已保存回复和精确审稿问题文件变化刷新；后端随阶段返回已读取源的比较基线，复用原保存/文件监听和比较，txt/md问题文件使用已有逐文件监听。已接收回复源不再匹配时提示待更新，问题原文不再匹配时提示关联待核对，不自动改关联或作者决定；无候选与已精简接收项同样参与。`AQ2-check4` 实际后端/MCP三项及宿主消息链两项exit 0，覆盖保存正文/回复、精简后正文、txt/md/tex问题、无关文件与跨项目；Python子进程核FakeHost、AQ根及非默认endpoint。

`AQ2-ui3` 正常Development、专属profile/pipe及私有未切桌面，实际鼠标打开审稿意见文件、键盘修改并保存后返回问题页，阶段由可撰写回复变为正文待处理并显示关联问题待核对；host/observer/outer均exit 0，Default前中后HWND15991058一致且宿主不在Default。截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-6e11150bad804890bf18ac6f618c66fc.png`、`ui-4c5c1bd9ffd746f388d09565c3e4cd21.png` 已实看。`AQ2-ui1` 快速打开文件时未实际编辑，观察器等待阶段变化超时、exit1；ui2交互和隔离通过后补充了精确问题失配提示，最终ui3覆盖该显示。全部原argv/cwd/env/stdout/stderr/真实退出及隔离证明保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AQ2-*`，不触真稿、不重载、不发行。

AQ1（AQ2/AQ3待完成，执行返修0）：唯一执行角色 local/01a22f9c-226b-7691-9b11-803ad714e3c8，独占产品/测试/UI/隔离配置/execution/Git租约。问题阶段按未拒绝的有效回复判断；仅有拒绝历史且正文已就绪时恢复“可撰写回复”，旧拒绝身份、内容和决定保留，已有有效回复及陈旧回复仍沿原规则。`AQ1-check1` 两项实际后端/MCP测试exit 0，覆盖共享两问题正文接收→回复拒绝→重新准备阶段、read_context保留拒绝、后续新回复接收、有效回复后又拒绝新候选、正文后变的待更新；对应目录及助手/阶段页复用原阶段消费，不新增台账或自动生成。业务Python子进程核FakeHost、AQ根及私有endpoint；argv/cwd/env/stdout/stderr/真实退出与child-proof在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AQ1-check1`。总控 `AQ-audit1` 实际首败原样保留，不触真稿或发行。


总控AP交付核对结案：实核本地/远端附注tag对象69ee55e7232cfe5430ad2924931ff76c3210ab1b、源码目标109589fa9a423004b6ea91a666463a1bf53d3cc7及SOURCE-COMMIT/双包SHA；controller-ap-release-meta.py实际读取正式Release API确认非草稿/非预发行、恰三附件digest逐一等于同一本地文件SHA，实际manifest及extensions.json登记local-research.latex-writing-tools 0.9.84/source=vsix/pinned，exit0。原API/argv/cwd/退出及结果见D:/latex-writing-checks/review-pdf-insertion-20261201/controller-ap-release*与controller-ap-tag-meta.json，必要发行检查/唯一构建/同包安装实际exit0和Node DEP0169警告保留AP-delivery-*。AP执行返修0，三批及原真实首败均保留；总控已审最终diff和必要消费者，复用有效后端/MCP/隔离bare备份精简及正常Development真实交互，不重复功能/UI/性能或包后冒烟。结案脚本首次按LF匹配CRLF索引段落失败，已保留原输出并按实际换行修正，仅部分计划文档已写，无产品或真稿写入。真实论文/state/候选批注决定依赖及用户窗口未改，不重载或重启，活动宿主加载未知；全部租约交回、无在途，plan/index/execution集中提交同步结案。

AP4发行安装（待总控独立核签）：0.9.84唯一构建源码 `109589fa9a423004b6ea91a666463a1bf53d3cc7` 普通push/fetch一致，`AP-delivery-build` 唯一构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.84/` 中VSIX SHA256 `ba16d22205e35edfb975963168c4fb83ba3bbe5f891fcf89c83a25e57bb3793b`、source.zip `1756664c21c7e8a0fcd1cf23cac04c2e5b68b011d60f92022884b6422639637c`、SHA256SUMS.txt `ae801e1d0a0eb29fcba0f26461ce690d7592ae85bf3bc239d54e38546115e070`。远端附注tag对象 `69ee55e7232cfe5430ad2924931ff76c3210ab1b` 指向该源码，注释含SOURCE-COMMIT及两包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.84) 非草稿/预发行，API恰三附件digest与本地一致。同一VSIX无force安装exit 0，CLI、实际manifest及extensions.json核实 `local-research.latex-writing-tools` 0.9.84、source=vsix、pinned；Node DEP0169警告如实保留。实际argv、日志、退出及元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AP-delivery-*`。未重载或重启，活动宿主是否加载未知；真实论文/state未改，未包后冒烟。此发行尾留待总控集中结案。

AP4发行准备：总控统一审核AP1–AP3通过，冻结 `26e3a17f010ed7b9c6077bb6bbd3b8b94da7e4d7`，执行返修0；复用已审有效功能及界面，不重复原功能、性能或包后冒烟。`AP-delivery-preflight` 实核0.9.84本地及远端tag不存在、目标dist不存在、远端master仍为冻结版本；正式Release查询按预期HTTP 404、实际exit 1。原argv/cwd/stdout/stderr及退出保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AP-delivery-preflight`。发行采用同一版本批、唯一构建及同包安装，暂不重载或重启。

`AP-delivery-checks` 版本/MCP及运行资源、源码测试入口闭包核对exit 0；隔离MCP两项及发行工具十三项均exit 0，测试中的网络结果由本地夹具模拟。各实际Python子进程正向核FakeHost、AP专属根和非默认endpoint，stdio registrations及CLI project限定隔离根；实际argv/cwd/env/stdout/stderr/退出与证明均在同名目录。

AP3（三批待总控统一审核，执行返修0）：工作台及评论列表按显式目标、当前编辑器或已选工作台项目选择项目；多根无明确目标时由用户选择，取消保持原状。跨项目先按现有未保存草稿流程处理，记录及同编号候选不跨repo/owner混用；移除工作区或转到无审核状态项目时停用旧页并保留草稿。正文块准备和迁移入口也跟随选中项目。`AP3-node7` 两项工作台及六项宿主定向exit 0，覆盖A→B→A、相同编号、问题目录、无状态项目、关闭项目、多根取消和迁移消费者；`AP3-chain3` 真实隔离bare Git备份与精简后生成并接收回复、再次备份、显式新批次沿稳定块重用1，核源码、session、问题与阻断，exit 0；GitHub身份元数据为本地桩，非真实gh。组合复用AP1关闭/重开及AP2批注/依赖保护，不称上述后端续链全由鼠标完成。

`AP3-ui4` 正常Development多根工作区、专属profile/pipe及私有未切桌面，实际鼠标在项目A/B/A切换，问题和评论列表分别显示所选项目；`AP3-ui8` 同条件实际准备Q1、本地夹具生成回复a并打开正常审核页面。两次host/observer/outer均exit 0，Default前中后HWND均15991058且宿主不在Default。四图已实看：`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-1bcceadba2604e7a90069c5d4699e93e.png`、`ui-ac88bfa9318a4d7b8b0a7e204ea7fee7.png`、`ui-56d39e048edf458fa895ff533a018a34.png`、`ui-75e822b197c2403798fc2a998bcf966f.png`。Codex附件及生成内容为本地夹具，未实网AI；业务Python子进程正向核FakeHost、AP根及私有endpoint。源码随后仅补无TeX提示及问题目录跨项目定位，已以node7有界验证；不称界面截图覆盖该新增路径。

实际首败保留：`AP3-node5` 无LaTeX项目原提示遗漏，修复后node6/7通过；`AP3-chain1` 夹具根未创建、`chain2` 测试错误要求回复文件末尾没有稳定块结束标记，修正断言后chain3通过。`AP3-ui1` 第二项目问题引文与文件不符，ui2观察器端口不符、ui3工作区替换未应用，均未通过；ui2/3已由隔离宿主正常退出；ui5观察器旧执行上下文失效；ui6/7夹具文件监听重复启动两个生成子进程造成锁冲突，ui8改成一次实际生成后通过。各次原日志、argv/cwd/环境、真实退出及子进程证明保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AP3-*`，不改签失败。真实论文/state未改，未调用真实AI、默认pipe、清理、构建、发行或重载。

AP2（AP3待完成）：显式新批次保留稳定块及问题，清除旧批次有效的数字/字母依赖，不将重用的1误绑定旧问题；无当前关联时仍显示待核对。新批次投影与基础采用当前已保存源码，旧批次投影错误及本地候选项映射不跨批复用；保留备份日志，当前或旧批仍有未完成任务、排队任务及未备份接收成果继续阻断。`AP2-check1` 对总控两项原红例复制夹具仅将读取已移除字段改为可选后均exit 0，原失败日志未覆盖；`AP2-check4` 六项后端/MCP及一项真实隔离bare Git备份精简exit 0，覆盖新旧session/重用1、无关项不满足旧问题、保存修改后接收、在途任务及未备份成果、旧按钮、批注保护与检查点；GitHub元数据使用明确本地桩，不查询真实gh，不删除对象。每业务Python子进程核FakeHost、AP专属根及非默认endpoint，argv/cwd/env/stdout/stderr/exit及child-proof在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AP2-*`。首次上下文检查命令误拼预期模型名导致mismatch，立即用正确预期复核match/continue，实际模型及档位未变，未在该误报期间执行写入。

AP1（后续AP2/AP3待完成）：现任唯一执行角色 local/01a22f9c-226b-7691-9b11-803ad714e3c8，独占产品/测试/UI/隔离配置/execution/Git租约。无待审候选但有已登记问题时，工作台以项目与批次身份展示问题阶段、准备及核对，不伪造候选ID；选择保持精确问题并支持关闭重开，出现新候选后可打开正常审核。原问题模式下拉框保留空关联问题。`AP1-node5` 三项工作台及一项实际宿主消息链定向exit 0，覆盖空问题选择、冷开/重开、陈旧快照拒绝、准备上下文和新候选回到普通页面；仅用本地夹具。

`AP1-ui5` 正常Development专属profile/pipe、私有未切桌面实点选择空关联Q2、鼠标关闭审核标签、命令面板重开并准备回复；本地Codex附件桩实际收到精确Q2，host/observer/outer均exit 0，Default前中后HWND均15991058且宿主不在Default。截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-911205aecf544f998eb45edb9e321ef6.png` 和 `ui-c72b29f9ffcd4bd389cc1b10ed50fc6f.png` 已实看；测试夹具预先在隔离状态记录作者例外，不称真实作者操作或实网AI。首败保留：ui1测试准备因Windows换行错算块边界exit 1；ui2交互完成但前中前台HWND不同，不能签隔离通过；ui4关闭按钮选择器错误导致observer/outer exit 1；node4新测试漏引fs exit 1，node5修正后通过。ui3通过隔离及准备但未覆盖关闭重开；最终按ui5。实际日志/argv/cwd/环境、子进程FakeHost/私有endpoint证明保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AP1-*`，不触真实论文、不清理。

总控AO交付核对结案：实核本地/远端附注tag对象ac74775d6a777603146dfc1980b2c4be6f3b4016、源码目标7efc188c5771e8fcfa8ec976452cd80a60725b8b及SOURCE-COMMIT/双包SHA；controller-ao-release-meta.py实际读取正式Release API确认非草稿/非预发行、恰三附件digest逐一等于同一本地文件SHA，实际manifest及extensions.json登记local-research.latex-writing-tools 0.9.83/source=vsix/pinned，exit0。原API/argv/cwd/退出及结果见D:/latex-writing-checks/review-pdf-insertion-20261201/controller-ao-release*，必要发行检查/唯一构建/同包安装实际exit0与Node DEP0169警告保留AO-delivery-*。AO执行返修1、原总控导航四组合首败及修复通过、原阶段真实失败均保留；复用有效后端/MCP/隔离bare备份精简/导出和正常Development实际交互，不重复功能/UI/性能或包后冒烟，不扩兜底/异常处理。真实论文/state/候选批注决定依赖及用户窗口未改，不重载或重启，活动宿主加载未知；全部租约交回、无在途，plan/index/execution集中提交同步结案。

AO4发行安装（待总控核签）：0.9.83唯一构建源码 `7efc188c5771e8fcfa8ec976452cd80a60725b8b` 已普通push/fetch核一致，`AO-delivery-build` 一次构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.83/` 中VSIX SHA256 `45163de0e23d0425892287a1eb4278017dca77cd8f4dc5582db96c4276d7a480`、源码包 `130212984daa66a0865a4ddd369c0e072bacfc21537c48ee951df440c7bd5437`、SHA256SUMS `b520beef27fa0f01128d2243e448c9e7de9faa42bd7d3daaedda1335e8e35d5c`。远端附注tag对象 `ac74775d6a777603146dfc1980b2c4be6f3b4016` 指向该源码，注释含SOURCE-COMMIT和双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.83) 非草稿、非预发行，API恰三附件digest与本地产物一致。同一VSIX无force安装exit 0；CLI、实际manifest与登记确认 `local-research.latex-writing-tools` 0.9.83、source=vsix、pinned；Node DEP0169警告原文保留。实际参数、日志、退出和元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AO-delivery-*`。未重载或重启，活动宿主加载未知；真实论文及状态未改，未包后冒烟。发行尾记录留待总控集中结案。

AO4预核：0.9.83本地/远端tag和dist目标不存在，正式Release API返回预期HTTP 404；远端master与冻结源码一致，实际检查见 `D:/latex-writing-checks/review-pdf-insertion-20261201/AO-delivery-preflight`。首次只读fetch因TLS意外EOF退出1（原工具输出保留本聊天），第二次fetch退出0，随后远端预核一致；未在失败时提交或发布。

`AO-delivery-checks` 版本/MCP与运行资源和源码测试入口闭包、隔离MCP两项和发行工具13项均exit 0；实际业务Python子进程核FakeHost、AO隔离根和非默认endpoint，stdio注册与项目范围限隔离根。原argv/cwd/env/stdout/stderr/exit及child-proof保留对应目录，复用已通过功能/UI结果，不重复性能或包后冒烟。

AO返修1（待总控复审）：总控实际工作台消息链发现，下一问题的候选被暂缓或筛选排除时，原导航仍错误停在该问题；四种单项/批量组合首败exit 1，原脚本与stdout/stderr/run在 `D:/latex-writing-checks/review-pdf-insertion-20261201/controller-ao-navigation`。现按实际候选和当前队列/筛选判断下一问题范围；范围内真正无候选时仍保留准备或正文阻断阶段，范围内定位冲突保留核对，不影响其他候选。`AO-R1-check2` 原四组合及四项工作台定向测试exit 0，覆盖无候选准备/阻断、排除范围、定位冲突、问题顺序及批量；argv/cwd/stdout/stderr/真实退出保留该目录。复用原AO有效UI和后端结果，无视觉变化未重跑界面；未触真实论文、默认pipe、用户窗口，不删除、不发行或重载。

AO3（三批待总控统一审核，执行返修0）：AI助手选择精确问题和阶段后进入原连接、聊天目标和预览流程，取消不连接或添加附件，预览及连接后重新检查状态和未保存源；审核页备份传项目及状态身份，命令面板备份/导出按工作区确定项目，多项目显式选择。`AO3-node4` 七项定向exit 0，覆盖真实命令选择链、首次和已有连接、取消、方案范围、旧状态/草稿和多项目；插件配置与Codex命令在专用夹具内，模拟重载命令不触实际窗口。`AO3-ui10` 正常Development、私有未切桌面实际鼠标核首次/已有连接、精确问题与阶段、当前/新聊天、取消及未保存源阻止附件；host/observer/outer均exit 0，Default前中后HWND均16320144，前两张预览及第三张源未保存截图实看，`ui-aec30f4ddb6143968c689f3decd8e87f.png`、`ui-15ec6439ae5d48ad84174735a52edf39.png`、`ui-fc5a309a18334eadb78279825ca09cfd.png`。后者只证明未保存编辑和附件未变，不称截图清晰展示警告。Codex附件及文件角色确认使用本地桩，不实网AI。

`AO3-ui8` 在审核webview焦点以鼠标执行B/C接收、手动成果备份及导出；本地裸远端master与项目HEAD均 `8037c93297d091a89312c74264b1b851f950f974`，1/2记录已精简，隔离 `submission/main.tex` 与 `reply.tex` 已生成。远端身份/私有资格、导出目录选择、自动备份和清理分别使用明示桩；清理是无操作，未验证真实删除，Git提交推送和导出本身实际执行。host/observer/outer均exit 0，Default前中后HWND均16320144，截图 `ui-7fb3925eecb8488e84e7b6438e366582.png`、`ui-b16bea999060418398c3323eb6d55d31.png` 已实看。`AO3-chain1` 从ui8已备份精简的隔离项目快照继续实际后端：拒绝旧回复a、正文4接收、新回复b接收、下一问题无候选可准备，再接收正文5使原回复待更新，exit 0；生成文字为本地确定夹具。界面精确导航与准备入口由AO2-ui3/4和AO3-ui10覆盖，非声称该后端续链全程鼠标操作。各业务Python子进程核FakeHost、AO根及私有endpoint；证据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AO3-*`，截图位于 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/`。

首败如实保留：node1取消测试夹具选择器误选、node2导出入口局部变量遮蔽导致失败，node4通过；ui1/2原生模态窗口未被观察器选中，ui3后台精简与预览复核并发拒绝，ui5测试桩语法错误且仅终止已核身份的专属私有宿主，ui6点击时序失败，ui9交互完成但前台HWND变化outer exit 1。ui7私有元数据测试桩未生效，实际 `gh` 对夹具仓库 `fixture/paper` 发起一次只读查询返回HTTP 404；仅隔离仓库本地产生提交，没有推送或上传；ui8改为拦截元数据并禁止真实gh子进程后通过。另有只读Node命令转义错误、一次不存在的 `D/DUMMY` 启动命令和一次错误日志路径查询，未写业务数据。所有失败原输出保留，不改签通过。真实论文/state及全局宿主未改，不删除、构建、发行、安装或重载。
AO3提交前首次 `git fetch origin` 实际exit 128，GitHub TLS连接意外EOF，未开始暂存或提交；再次只读fetch exit 0，确认HEAD与origin/master仍均为 `04a1522d8ca6a0d8530c53ac058d5090165579b6` 后继续。
AO2（AO3及总控审核待完成，执行返修0）：按问题表向后推进并停在无候选的准备或阻断阶段，显示精确问题和阻断编号；保留已选共享问题、筛选与草稿，阶段显示时隐藏旧项就绪和批注，刷新保持当前问题。“本轮已核对”同时比较阶段和就绪，相关变化转需复核，无关前缀保持。`AO2-node4` 工作台实际消息链单项及批量、共享问题、阶段刷新及核对变化定向exit 0。`AO2-ui3`、`AO2-ui4` 正常Development专属profile/pipe、私有未切桌面真实鼠标分别从问题1接收回复进入问题2无候选准备及正文3阻断，问题3候选保留，两模式均实看；host/observer/outer均exit 0，Default前中后HWND均15991058，宿主不在Default。前者准备入口实际生成精确问题附件，AI/Codex为本地桩。截图依次 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-77a966b2f4834f8aaa690b676865dc25.png`、`ui-6a48ba7be535449bb77c2e7470eddfc6.png`、`ui-431ce4ef357741f7bab3c15981eab0c1.png`、`ui-bc7f4c22ac754b5abaa11caaa56ef68e.png`；UI后补了同阶段刷新处理，已以消息链定向覆盖。`AO2-ui1` 功能交互完成但前台HWND变化，outer exit 1，不当隔离通过；`AO2-ui2`交互与隔离通过后为避免显示旧项状态调整客户端，最终以ui3/4为准。原argv/cwd/env/退出及child-proof在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AO2-*`，不触真实论文、不删除截图或对象。
AO1（后续AO2–AO3及总控审核待完成，执行返修0）：现任唯一执行角色 local/01a22f9c-226b-7691-9b11-803ad714e3c8，独占产品/测试/UI/隔离配置/execution/Git租约。拒绝旧回复保留身份与内容，不再覆盖新有效回复的阶段；同步真实内容变化传递依赖链需复核，成功返修普通正文解除自身旧标记，后续变化可再次标记，单纯锚点移动不标记。`AO1-check6` 实际后端及MCP三项exit 0，核旧拒绝/新接收、有效旧回复更新、A→B→C同步/返修/再变及独立项；`AO1-check4` 真实隔离bare Git备份和精简链exit 0，核依赖返修及三项最终接收。原总控 `AO-audit-dependencies` 和 `AN-audit-rejected` 首败保留；`AO1-check1/2` 备份夹具触及同步边界（含换行变化），`AO1-check3` 同步后单方案转显式方案未选择A，均exit 1并保留原日志，修正夹具后check4通过。每业务Python子进程核FakeHost、AO根及非默认endpoint；实际参数/环境/日志和退出保留AO1-*，未删除对象或触真实论文。
总控AN交付核对结案：实核本地/远端附注tag对象9310472b4afdb17edf6d1576cfbbbdfca7054bd9、源码目标e23f9e0fef16e5415b9d82b63d7a03aebf60a69d及SOURCE-COMMIT/双包SHA；controller-an-release-meta.py实际读取正式Release API确认非草稿/非预发行、恰三附件digest逐一等于同一本地文件SHA，实际manifest及extensions.json登记local-research.latex-writing-tools 0.9.82/source=vsix/pinned，exit0。原API/argv/cwd/退出与结果见D:/latex-writing-checks/review-pdf-insertion-20261201/controller-an-release*，发行必要检查/唯一构建/安装实际exit0与Node DEP0169警告保留AN-delivery-*。AN执行返修2及总控原红例/通过、所有前期失败保留；复用有效完整流程及正常Development真实鼠标证据，不重复功能/UI/构建/性能或包后冒烟。总控只读曾误猜R2统一stdout.log缺失，后按controller/targeted分项原日志核对，非产品失败。plan/index/execution集中提交同步结案，真实论文/state/候选批注决定依赖及用户窗口未改，未重载或重启、活动宿主加载未知，无在途。

AN4发行安装（待总控核签）：0.9.82唯一构建源码 `e23f9e0fef16e5415b9d82b63d7a03aebf60a69d` 已普通push/fetch核一致；`AN-delivery-build` 一次构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.82/` 中VSIX SHA256 `d16c95724567ed3051b6d286f9eeed6673c14853ada11784d81396f70aa11b70`、源码包 `3ddd92dfe01286de1960d2fc618440c5f905e375bc8436254ba5135b8ddb2f9c`、SHA256SUMS `35d44357b6d6353844b7a0a2ceadef09b50b901e553ce90ca7af91de5cb01e37`。远端附注tag对象 `9310472b4afdb17edf6d1576cfbbbdfca7054bd9` 指向该源码，注释含SOURCE-COMMIT和双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.82) 非草稿、非预发行，API恰三附件digest与本地产物一致。同一VSIX无force安装exit 0；CLI、实际manifest与登记确认 `local-research.latex-writing-tools` 0.9.82、source=vsix、pinned；Node DEP0169警告保留。实际参数、日志、退出及元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AN-delivery-*`。未重载或重启，活动宿主加载未知；真实论文及状态未改，未包后冒烟。发行尾记录留待总控集中结案。
AN4发行预核：0.9.82本地及远端tag不存在、dist目标不存在、远端master为deabaf3619d1e8e67546122962225d51cb493cba；正式Release API按预期返回HTTP 404、真实exit 1。`AN-delivery-checks` 版本/MCP和运行资源、源码测试入口闭包核对exit 0，隔离MCP两项和发行工具13项均exit 0；业务Python实际子进程核FakeHost、AN专属根与私有endpoint，stdio registrations和CLI project限定该根。参数、环境、stdout/stderr、退出及child-proof保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AN-delivery-*`。复用AN及两次返修已审有效功能和UI，不重复性能、全功能或包后烟。
AN返修2（待总控复审）：AI助手选择已完成且未变化的问题时，复核状态版本后明确提示本轮审核已结束、无需准备回复，不误报状态变化或生成附件。总控原实际hostFixture红例 `controller-an-completed-question.cjs` 现exit 0；`AN-R2-node` 实际命令定向测试exit 0，保留正文未就绪、回复更新和未保存缓冲保护。总控首败的完整工具输出在总控聊天，未伪称磁盘原stderr；本次argv/cwd/环境/stdout/stderr/exit在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AN-R2-node`。复用AN-R1有效UI及原功能验证，不重跑界面、MCP整组或性能；未触真实论文状态、不发行或重启。
AN返修1（待总控复审）：单方案实际无显式option接收时，精简保留真实版本、正文与空方案字段，不猜多方案；`AN-R1-check2` 两项实际MCP定向exit 0，覆盖单方案自动及作者主动精简、read_context和后续回复生成，检查点Git为隔离桩。同版本刷新将回复就绪传给客户端并即时重算按钮，保留草稿；AI助手实际选择精确问题并按阶段共用回复准备入口，未就绪先准备正文返修，已有回复按当前阶段处理，相关源未保存时阻止交接。`AN-R1-node4` 三项宿主、真实客户端消息与按钮函数消费及任务选择定向exit 0。

`AN-R1-ui14` 正常Development、专属profile/pipe和私有未切桌面实际鼠标经AI助手选任务及精确问题，分别核未就绪正文返修附件与B/C接收后就绪回复附件；host/observer/outer均exit 0，Default前中后HWND均2885966、宿主不在Default。隔离文件角色及其确认、MCP登记与Codex附件为本地桩，未实网AI；实际业务Python子进程正向核FakeHost、隔离根与私有endpoint。三图已实看，位于 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/`，分别为 `ui-18b9c3db80024159830d49cb05d74384.png`、`ui-a09e6b1a04a745dcbf5864124e5bc2a7.png`、`ui-c0ebfd94ac8d4fc9abcec77d5e7271e8.png`。全部运行参数及日志在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AN-R1-*`。

首败保留：UI1/6启动或隔离夹具失败、UI2–8选择器/夹具问题、UI9/10等待与选择器问题；UI11/12/13功能完成但Default前台发生变化，outer exit 1，原因未知，不当作隔离通过；其中先前MCP登记隔离桩加载顺序错误引起业务子进程被隔离断言拒绝，UI14修正测试桩顺序后通过。用户真实论文和状态未改，无实网AI、清理、发行、重载。
AN3（三批待总控统一审核，执行返修0）：已接收回复在关联正文新接收后进入“回复待更新”，按当前保存内容准备新编号候选，原回复及决定保留；完全覆盖旧已接收位置且问题关联一致的新接收项替代旧版本作为后续依据，部分重叠保留冲突核对。工作台、目录、回复任务及所选批注交接携带阶段与精确问题，正文未就绪引导先处理正文。`AN3-check3` 两项实际MCP定向exit 0；`AN3-node2` 七项宿主与任务定向exit 0。`AN-ui7` 正常Development、私有未切桌面真实鼠标完成正文B/C接收→隔离bare Git备份并精简→准备和本地夹具生成回复a→接收→新正文4接收→准备更新并生成新回复b→接收→下一问题3；原a保留，最终1/2/4/a/b已接收、3待审，1选B、2选C。AI输出与Codex附件使用本地桩，不代表真实AI服务。host/observer/outer均exit 0，Default前中后HWND均15991058，宿主不在Default；三张实际截图已逐张实看，路径与argv/cwd/env/退出和子进程隔离证明见 `D:/latex-writing-checks/review-pdf-insertion-20261201/AN-ui7`。最后将替代条件从重叠收紧为完全覆盖后重跑MCP两项；UI7中的完整替换满足该条件。备份日志实际记录1/2、a及4的检查点，不声称b已备份。

首败均保留：`AN3-node` 原测试文案断言与任务描述调整不一致，修正文案后`AN3-node2`通过；`AN-ui1`、`AN-ui2` 观察器点击时序失败；`AN-ui3` 发现正文接收后未停留更新阶段，修正后通过；`AN-ui4`及`AN-ui6`功能操作完成但Default前台HWND发生变化、outer exit 1，原因未确定，不能称其隔离检查通过；最终`AN-ui7`上述完整隔离检查通过。无实网AI、真实论文写入、默认pipe、删除、发行或重载。

AN2（待AN3及总控审核）：回复就绪信息由后端cards传到工作台、目录和问题卡；阻断项保留所选身份并阻止整批接收，旧内容与批注仍可查看。决定后按已选问题的正文、回复和问题顺序推进，单项/顶部与编辑器决定复用相同推进，批量按精确问题使用同一后续问题选择；手动导航筛选不变。`AN2-check6` 总控共享项红例及七项工作台定向、`AN2-check7` 六项inline及两项隔离MCP均exit 0；覆盖回复a后进下一问题正文2、共享问题、准备阶段、筛选/草稿/新版导航、批量选择保留和阻断数据。`AN2-check` 首次批量测试暴露空问题键错误，修复后通过，原日志保留。业务Python子进程核FakeHost、AN根与私有endpoint，argv/cwd/env/stdout/stderr/exit在AN2-*；实际完整界面链留AN3验收。

AN1（待后续批及总控审核）：自动和作者成果检查点精简时保留实际已接收版本、方案、正文片段和精确锚点，释放完整候选历史引用；旧数据无证明时不补造。回复准入及按需AI上下文读取精简事实和现稿，正文变化仍阻断；独立变更后已接收锚点按既有事务重绑定。`AN1-check3` 实际隔离Git裸远端备份B/C接收→自动精简→回复生成→现稿改变阻断、AI上下文及候选对象不再被引用通过；`AN1-check` 原自动精简保护和相关MCP用例通过；`AN1-check4` 作者主动成果精简及旧检查点保护通过。首次 `AN1-check2` AI上下文夹具漏提供roles.files导致exit 1，修正夹具后通过，原日志保留。各业务Python子进程核FakeHost、AN根和私有endpoint，实际argv/cwd/env/stdout/stderr/exit在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AN1-*`；未删除对象，不触真实论文。

总控AM交付核对结案：实核本地/远端附注tag对象7925df68064f0695824c2c344945570c55d63f39、源码目标45f2b39a555de98febea930c3288f437ea20c735及SOURCE-COMMIT/双包SHA；controller-am-release-meta.py实际读取正式Release API确认非草稿/非预发行、恰三附件digest逐一等于同一本地文件SHA，实际manifest与extensions.json登记local-research.latex-writing-tools 0.9.81/source=vsix/pinned，exit0。原API/argv/cwd/退出与结果见D:/latex-writing-checks/review-pdf-insertion-20261201/controller-am-release*，发行检查/唯一构建/安装实际exit0与Node DEP0169警告保留AM-delivery-*。AM执行返修1及总控共享问题首败/通过、所有前期失败保留；复用有效后端/MCP/导航和正常Development真实鼠标证据，不重复功能/UI/构建/性能或包后烟。plan/index/execution集中同步结案，真实论文/state/候选批注决定依赖及用户窗口未改，不重载或重启、活动宿主加载未知，无在途。

AM4发行安装（待总控核签）：0.9.81唯一构建源码 `45f2b39a555de98febea930c3288f437ea20c735` 已普通push/fetch核一致，`AM-delivery-build` 一次构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.81/` 中VSIX SHA256 `d2e592ea9e6f63f712b97e2bc8cd7cafee33e82db62c12d83303d778f606be1e`、源码包 `390e2e13c79c3a8315fc4dd73a9a6d2ce80209b5290dd803109f6abf6cd66a10`、SHA256SUMS `35b4f3448938526d399664043f079e820d561a6ada8cb85fdf29448b272b3366`。远端附注tag对象 `7925df68064f0695824c2c344945570c55d63f39` 指向该源码，注释含SOURCE-COMMIT和双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.81) 非草稿、非预发行，API恰三附件digest与本地产物一致。同一VSIX无force安装exit 0；CLI、实际manifest与登记确认 `local-research.latex-writing-tools` 0.9.81、source=vsix、pinned；Node DEP0169警告保留。实际参数、日志、退出及元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AM-delivery-*`。未重载或重启，活动宿主加载未知；真实论文及状态未改，未包后冒烟。发行尾记录留待总控集中结案。

AM4发行预核：0.9.81本地和远端tag不存在、dist目标不存在，远端master为28fc1b00cb5f196a965f3b09df4bc9dbbfe10d8f；正式Release API预期404，真实exit 1。`AM-delivery-checks` 版本/MCP和运行资源及源码测试入口闭包资格exit 0，隔离MCP两项及发行工具13项均exit 0；每业务Python子进程正向核FakeHost、AM专属根和私有endpoint，stdio registrations与CLI project限定该根。实际argv/cwd/env/stdout/stderr/exit与child-proof保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AM-delivery-*`。复用AM/R1审核通过的功能与UI证据，不重复性能、界面或包后烟。

AM返修1（待总控复审）：总控实际消息链红例 `controller-am-shared-question.cjs` 中，Q1关联1/2、Q2关联1/3，选中Q2并接收共享正文1后原实现误进2，exit 1。现优先选当前问题且须实际包含当前项，否则退回首个实际关联问题；单项、顶部入口复用该导航，批量继续使用所提交的精确问题身份。`AM-R1-check` 同一总控红例现实际进入3、exit 0；五项定向工作台测试exit 0，覆盖选中共享问题、无效或空选择后备、同问题最后正文后的回复准备、较新导航、筛选及批量推进。原AM后端和UI证据复用、不重跑；实际argv/cwd/env/stdout/stderr/exit保留对应目录，真实论文和状态未改，未发行或重启。

AM1–AM3（初次交包时返修0，后经总控审核返修1）：现任唯一执行角色 local/01a22f9c-226b-7691-9b11-803ad714e3c8。按精确问题和已声明依赖派生回复准入，必要正文须实际接收保存，记录所选方案和版本；拒绝、缺失、未接收或源冲突保持阻断，作者经宿主确认可记录特定问题的无需正文修改例外。旧回复及批注保留，正文变化时需重核；单项和批量复用后端条件，不能把同批尚未接收正文当作满足前置。按问题优先剩余正文，之后由用户准备回复交接，回复审核后进入下一问题；保留筛选、草稿及较新导航保护。无审稿问题的普通写作仍可使用。

`AM-check8` 实际Python子进程定向13项、`AM-check9` 后续变化及已接收回复提示1项、`AM-node4` 宿主和导航等12项均exit 0；覆盖部分接收、B/C、共享依赖、混合批量、旧回复、冲突、无关联、作者确认及拒绝、草稿和筛选。每业务Python子进程正向核FakeHost、AM专属根及非默认endpoint；宿主确认通过专属私有pipe真实委托。各运行的argv/cwd/环境/stdout/stderr/exit和子进程证明见 `D:/latex-writing-checks/review-pdf-insertion-20261201/AM-*`。

`AM-ui12` 正常Development实际注册链、专属profile/pipe和私有未切桌面鼠标验证未保存草稿阻断、正文1/2接收、问题1准备回复、隔离固定响应生成并审核回复a、导航至问题2、拒绝正文3及作者明确选择问题2例外；host/observer/outer exit 0，Default前中后前台HWND 15991058一致，隔离宿主不在Default。已实看 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-861d483e89f24d78a681238b6bae56c9.png`、`ui-877d454ea6574665ac28766456d8489f.png`、`ui-695a40c6f3e24e5ba9472cb213fe1d84.png`。无关服务、备份及Codex添加上下文为隔离桩，未调用真实AI；不代表真实论文已执行。

首败保留：`AM-check3` 测试误取返回version，`AM-check5` 旧测试要求AH_PROOF环境变量；修正测试后通过。`AM-ui1/3` 观察器过早点击禁用按钮、`AM-ui2` 夹具脚本名遮蔽Python标准库、`AM-ui4–7` 私有桌面原生模态确认不可由观察器获取；改为同样需要作者显式选择的宿主QuickPick，后续通过。UI5还暴露客户端布尔值取矩形问题，已修复。一次UI5只读诊断在打开私有桌面失败后误以空句柄枚举Default窗口元数据，未对窗口输入或改变焦点；该次工具结果留于聊天，未伪称有独立原始日志。真实论文及state未改，未重载、重启、打包或发行；交包前冻结资源。

总控AK+AL交付核对结案：本地/远端附注tag对象70facb5f86c9b8938782edc3131eda728fa348c7、构建目标4207b2aea6960fcec0bf5ca587441b9247909f23及注释双包SHA一致；controller-al-release-meta.py实际读取正式Release API，恰三附件digest逐一等于本地SHA，实际manifest/extensions.json登记local-research.latex-writing-tools 0.9.80、source=vsix、pinned，exit0。API/argv/cwd/退出/结果保留D:/latex-writing-checks/review-pdf-insertion-20261201/controller-al-release*，发行构建/安装exit0及Node DEP0169警告见AL-delivery-*。复用AK-check7/green5/6双入口四候选编译与页面、AL-check3实际MCP消费者有效结果，不重复构建/测试/UI/PDF/性能或包后烟。AK/AL执行返修0，原现场回归和全部首败保留；plan/index/execution集中结案。真实论文/state/候选/批注/决定/依赖及用户窗口未改，state快照后变化和科研引用未核验局限保持，不称真实PDF已更新；未重载/重启，活动宿主加载未知，无在途。

AL3发行安装（待总控独立核签）：0.9.80唯一构建源码 `4207b2aea6960fcec0bf5ca587441b9247909f23` 已普通push/fetch核一致；`AL-delivery-build` 一次构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.80/` 中VSIX SHA256 `0e9e7341a64fa4b8ef0d29f873328efd4cbfc0798c1e4384fc777f95dc06d20e`、源码包 `8d8f17d7b1073203e9a5639be1b0da20313a16623168124f68668a0b166a55d8`、SHA256SUMS `6cce107640f3270dca0cbb426b9faaeacbe621ff6e82032df9211ccbdb0aae36`。远端附注tag对象 `70facb5f86c9b8938782edc3131eda728fa348c7` 指向该源码，注释含源码提交和双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.80) 非草稿、非预发行，API恰三附件digest与本地产物一致。安装同一VSIX exit 0，CLI、实际manifest及登记确认 `local-research.latex-writing-tools` 0.9.80、source=vsix、pinned；Node DEP0169警告保留。实际参数、日志、退出和元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AL-delivery-*`。未重载或重启，活动宿主加载未知；真实论文和状态未改、真稿PDF未刷新，AK快照后真实state已变及引用核验局限不变。未包后冒烟，待总控独立meta和集中结案。

AL3发行预核：0.9.80本地及远端tag不存在、dist/v0.9.80不存在，远端master为6f0e7af7ccd407ca22645b4eff7675043ba69cc9；正式Release API返回预期404（真实exit 1）。实际argv/cwd/stdout/stderr/exit保留于 `D:/latex-writing-checks/review-pdf-insertion-20261201/AL-delivery-preflight`；复用AK/AL已审核功能及隔离PDF证据，不重跑UI、PDF或性能。版本与MCP/资源闭包检查通过后，按一次构建、正式发布、同包安装执行，不重载或重启。

`AL-delivery-checks` 实际版本0.9.80、MCP及运行资源/源码测试入口闭包核验exit 0，隔离MCP两项和发行工具13项均exit 0；实际Python子进程各自核FakeHost、AL专属根和私有endpoint，stdio registrations及CLI project限定在该根。完整argv/cwd/env/stdout/stderr/exit及child-proof保留该目录，工具测试中的网络重试为模拟输出。

AL1–AL2（待总控审核，返修0）：MCP initialize 以短提示指向 get_instructions core；唯一详细指引位于 collaboration-guide 的候选生成模块，按需核当前源/稳定块/批注和版本，区分独立段落 slot 与所属块内句中插入，核完整 TeX 结构及 prepare_block 的 apply=false 预览／原版本执行。实际修改重叠先核 existing 编号和版本，独立候选的 PDF 比较上下文交叠不合并编号、不改变决定或手改状态规避；保存不等于作者接收。README 简要说明，不改全局规则或真实论文，不增加普通写作编译步骤。

`AL-check3` 四项实际 MCP 定向测试 exit 0：Server.initialize 和 tools/call 获取 core、可选 writing/feedback、同版 rules_receipt 省略与旧版重取、非会话隐藏状态；真实 stdio 子进程读取初始化和 core，普通 read_context 不附整段规则；prepare_block 实际预览、返回身份与源/state版本校验、应用、陈旧拒绝，及既有候选写入/批注保护。每业务 Python 进程在自身核 FakeHost、AL专属根和非默认私有 endpoint；stdio registrations 与 CLI project 均受根限制。argv/cwd/env/stdout/stderr/exit及child-proof在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AL-check3`，此前 `AL-check1` 三项和 `AL-check2` 四项均 exit 0；一次只读 rg 的 Windows 通配路径误写 exit 1，改用 `-g` 后正常。已核现有 build.py 包含该协作指南和测试入口，未构建；未调用真实AI或真稿MCP，未清理、发行、安装、重载或重启。AK原现场回归和快照局限保持，原有效验证未重复。

AK1–AK2（待总控审核，返修0）：0.9.79现场回归1；`AK-red1` 对只读快照实际preview 177复现四项比较范围误判，exit 1。95为非空替换，178为独立空slot，后者落在95扩展的上下文内而非实际修改内。现按安全slot切开比较上下文并保留格式环境内部边界，真实重叠仍明确拒绝；原编号、选项、句子上下文及导航继续独立。`AK-check7` 四项exit 0：实际preview混合两个替换及两个slot、反向登记、同段、quote和textbf参数、A/B/C与邻文；以隔离定位替身模拟同点真实冲突，拒绝且旧PDF、导航、SyncTeX字节不变；另覆盖原单slot编译失败保护、句中上下文及不安全环境。隔离夹具定位替身只用于冲突测试，不代表真实现场有冲突。

最终源码下 `AK-green5`、`AK-green6` 分别以快照中177、178精确版本及各自compare_id实际调用preview，latexmk均exit 0，shown_ids均为96、178、95、177；导航映射覆盖四项，178入口含A/B/C映射。两份PDF位于各自 `project/.latex-build/review-diff/current/main-review.pdf`；`AK-render5`、`AK-render6` 的第8、9、10页已逐张实看，表格177、替换95/96与新增178独立，178入口显示A/B/C。快照仅含必要源、对象、图片和项目类文件；编译使用真实项目自带资源，引用渲染不是科研引用核验。复核时真实main.tex及回复源与快照相同，真实state已不同，结果仅适用于快照，未更新真实PDF或覆盖用户变更。

失败保留：`AK-green1` 缺项目ieeecolor.cls、`AK-green2` 缺logo.eps，补入真实只读资源后通过；`AK-check1/2` 测试夹具标记边界/嵌套不合法，`AK-check4` 暴露格式环境被裁断，修正后通过；`AK-check6` 冲突替身函数签名错误，check7通过。首败及各实际argv/cwd/env/stdout/stderr/exit、编译日志与子进程FakeHost/专属根/私有endpoint证明保留在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AK-*`；只读诊断脚本误与Python inspect模块同名曾报错，后续独立入口无此问题。未调用真稿MCP、默认pipe或实网AI，不删除/清缓存，不构建发行安装或重载重启。

总控AI+AJ交付结案：独立核本地/远端附注tag对象be2237674fa2f29e5f5b5a9106d87841624b0e33、源码目标3dad8f5bb807ede80c74e0c375484d4451776ac3与注释双包SHA；controller-aj-release-meta.py读取正式Release API，恰三附件digest逐一等于本地SHA，实际manifest及extensions.json登记local-research.latex-writing-tools 0.9.79、source=vsix、pinned，exit0。真实API/argv/cwd/退出/结果在D:/latex-writing-checks/review-pdf-insertion-20261201/controller-aj-release*，原发行安装证据AJ-delivery-*与Node DEP0169警告保留。统一最终审核及总控宏参数句中插入+独立插入实际preview补验见plan，首轮夹具锚点拒绝与日志覆盖事实如实保留；AI/AJ返修均0，不重复已有测试/UI/编译/安装或包后烟。plan/index/execution集中结案，真实论文/state/候选/批注/决定/依赖与用户窗口未改，不自动重载或重启，活动宿主加载未知；隔离快照缺外部aux的??及真稿后续变化限制保持，不称真实PDF已更新，无在途。

AJ4 发行安装：0.9.79 唯一构建源码 `3dad8f5bb807ede80c74e0c375484d4451776ac3` 已普通 push/fetch 核一致；`AJ-delivery-build` 一次构建 exit 0。`D:/GitRepo/texscholar/dist/v0.9.79/` 中 VSIX SHA256 `6e0ce75764b98f2ff8be9cf5f49ca5d4bcc57b676f83360916a9d98d5c671da4`、源码包 `43092f8efaf1b7c6afca662a041ccb49982013812be57735cfa21014c0764b56`、SHA256SUMS `18c1fcc3abfd2f8a8184aa1516f3bac3e1efc6d3cf04afb18f1b15977c41cfe5`。远端附注 tag 对象 `be2237674fa2f29e5f5b5a9106d87841624b0e33` 指向该源码，注释含源码提交和双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.79) 非草稿、非预发行，三附件 API digest 与本地产物一致。安装同一 VSIX exit 0，CLI、实际 manifest 和登记确认 `local-research.latex-writing-tools` 0.9.79、source=vsix、pinned；Node DEP0169 警告保留。日志与实际参数、退出及元数据在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AJ-delivery-*`；未重载或重启，活动宿主加载状态未知。无包后冒烟，待总控独立核签结案。

AJ4 发行预核：本地及远端 v0.9.79 标签不存在，dist/v0.9.79 不存在，远端 master 为 2a59d58b37219536ace11ce3c45ea1c50792f4d7；Release API 返回预期 404，真实 exit 1。各 argv/cwd/stdout/stderr/exit 保存在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AJ-delivery-preflight`。统一审核已通过，复用 AI/AJ 功能及界面证据，版本更新后仅执行规定发行检查，成功后一次构建、发行及同包安装，不重载或重启。

`AJ-delivery-checks` 版本与 MCP、运行资源和源码测试入口闭包核验 exit 0；隔离 MCP 两项及发行工具13项均 exit 0。实际 Python 子进程内核 FakeHost、专属测试根和非默认 endpoint，stdio registrations 与 CLI project 在该根内；完整参数及日志见该目录。工具测试中的网络重试文字为模拟输出，非实际 GitHub 请求。

AJ1–AJ3（返修0，待总控审核）：翻译按可唯一归属的分段保留服务返回；标识缺失或错位时显示已有译文及缺失提示，无法归属内容明确标为不代表本项，空响应报错，不猜补公式。单条和批量不完整译文可重试，客户端与宿主均禁止其作为批注选区；完整译文继续原路径及版本、来源、草稿保护。顶部固定“接收推荐项”复用当前项 accept A，“拒绝所有项”复用当前项 reject，缺 A 禁用，原卡片与旧工具栏配置保留。README 已说明范围。

`AJ-red1` 实际翻译调用以错位标识复现整批丢失，exit 1；`AJ-check1` 首轮两项旧断言失败，修正预期后 `AJ-check4` 最终翻译12项 exit 0，覆盖完整／缺失／错位、分段归属及乱序、无法归属附加内容、空返回、单次请求与恢复；每 Python 业务子进程核 FakeHost、专属根及非默认 endpoint。`AJ-node1` 一项旧错误文案断言失败，恢复兼容措辞后 `AJ-node2` 受影响18项 exit 0，含部分译文不可选及重试、翻译版本与草稿、问题卡身份及旧工具栏配置。实际参数、环境、日志和退出保留 `D:/latex-writing-checks/review-pdf-insertion-20261201/AJ-*`；包装清单已核现有三个运行文件与相关测试入口，未构建发行。

`AJ-ui1` 问题模式切换后未等按钮恢复即点击，observer/outer exit 1，原日志保留；`AJ-ui2` 等待实际可操作后 host/observer/outer 均 exit 0：私有未切换桌面鼠标验证段落模式当前1接收 A、未保存正文拒绝且源码状态不变，问题模式当前2拒绝、其他项不变；`AJ-ui3` 反向验证段落模式拒绝1、问题模式接收当前2的 A，其他项不变，尤其问题页显示关联3时顶部仍操作编号2。两次 Default 输入桌面及前／中／后前台 HWND 2885966 一致，宿主不在 Default；独立 profile、私有 pipe、FakeHost 和专属项目已核。正常 manifest/main 激活，非相关服务隔离桩、后台备份禁用，翻译由本地固定响应提供，不外发；FakeHost 事务为隔离实现，不称真实稿写入验证。

已逐张实看 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-c885b7f3dfb9477882e3c50e2e481017.png`（已有中文及不完整提示）、`ui-ee91c81d3db6419081def518bd9d661c.png`（未保存拒绝）、`ui-c3df026632d347a38554494e10513534.png`（切换中禁用）、`ui-78c4e63778e84b2b8d54f1bc315e278d.png`、`ui-41be345411c44ee4ad88ec376dd87570.png`、`ui-0829e456a4a2483da9f92629918961f4.png`（两模式及结果）。最后补充纯错误提示前缀、标识恢复和额外无法归属内容的提示，不改变已实看的警告路径及按钮；翻译逻辑由最终测试覆盖。未触真实论文、默认 pipe、用户窗口或实际翻译服务，未删除、打包、安装、重载或重启。AI隔离快照缺外部 aux 显示 ?? 且真稿后续变化，仍只证明快照，真实 PDF 未更新。

AI1–AI2（返修0，待总控审核）：现任唯一执行角色 local/01a22f9c-226b-7691-9b11-803ad714e3c8 接替已结束并释放租约的 local/01a21288-5815-7312-b496-006ade07bede；实核 gpt-6.1-terra/high、priority，match/continue。原真实失败中段落范围跨相邻问题，片段从未闭合分组内部开始，句子扫描深度变负，导致 doneissue 被比较环境截断。现对不完整分组明确报错；原生空槽及已声明唯一零参命令行后的零长插入，经完整源安全边界及环境验证后独立显示新增，句中插入保留句子上下文；不安全环境或重叠明确拒绝并保留原 PDF。

`AI-red2` 以现场必要只读快照经实际 preview 复现六项失败，latexmk exit 12；`AI-red1` 缺 block_snapshot 对象失败。`AI-check2` 定向24项 exit 0，最终 verbatim 辅助修改后 `AI-check3` 相关两项 exit 0，含故意编译失败 exit 12 后 PDF、导航和 SyncTeX 保留；各业务 Python 子进程正向核 FakeHost、专属根和非默认端点。`AI-green8` 用最终源码及已核一致的隔离快照实际编译 exit 0，六项 aq/ar/hd/he/hf/hg 各有独立 Addition only 比较块，最终生成 TeX 中无相邻 doneissue 被吞入；`AI-render2` 第13/14/15/16/21/22页逐页实看。PDF 位于 `D:/latex-writing-checks/review-pdf-insertion-20261201/AI-green8/project/.latex-build/review-diff/current/Response to Reviewers-review.pdf`。隔离快照缺正文外部 aux，部分表引用显示 ??，原失败日志亦报缺 aux；不能声称引用全部正确或真稿 PDF 已更新。用户继续编辑，真实 state 和回复源在快照后已变化，结果仅适用于该快照，未覆盖或重新同步真稿。

原始 argv/cwd/env/stdout/stderr/exit、child proof、编译日志及渲染图均保留在 `D:/latex-writing-checks/review-pdf-insertion-20261201/AI-*`。`AI-green1/2` 因不完整组拒绝，发现另两项同为零参宏后插入；green3 变量名遮蔽命令，green4 缺两张 epsfig 资源，green5 发现用户现场变化而停止；修正隔离夹具后 green6/7/8 通过。pypdf 有重复 Group 警告；只读查找曾误猜生成 TeX 路径，改用实际路径核验。未删除文件、运行真稿 MCP、修改真实论文或提前构建发行安装，未重载或重启。

总控AH3独立交付核对通过：本地/远端附注tag对象ba9fe6040e2a7b7f80fdd4a616b7dff54c2edd56、构建目标254e593db0df003717eb74d628bb60b905b0df57及注释双包摘要一致；controller-ah-release-meta.py实际读取正式Release API，三附件digest与本地产物SHA一致，实际manifest及source=vsix/pinned登记0.9.78，exit0。原API/argv/cwd/退出/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ah-release*；发行安装原日志AH-delivery-*、build/安装exit0及Node DEP0169警告保留。复用AH-check8/R1-check4有效功能覆盖，不重复构建/安装/功能组/UI/性能或包后冒烟。AH返修1，plan/index/execution集中结案；未操作真实论文/批注/候选/依赖/登记或真稿MCP，未实际返修R2-Q2/R4-Q1，未重载/重启，活动宿主加载未知，无在途。总控外置meta脚本一次补丁未匹配实际已正确行，未启动产品操作；初次集中只读输出被截断后仅补读AH必要段及交付记录。

AH3发行执行：0.9.78唯一构建源码 `254e593db0df003717eb74d628bb60b905b0df57` 已普通推送并fetch核一致；`AH-delivery-build` 一次构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.78/` 的VSIX SHA256 `25a6747e5c41c0ad182d456ccd873bb549aab66e5b9a9c9326f07ee50ea4b6a5`、源码包 `aba2cbd6b17a0d30bf85e76815fc597e9cd940bba5110d87e8adf15433f8c0fd`、SHA256SUMS `e47d93c9b7309b456b06a867a1407d002c1c290db300fbcf406deb99d262c2dc`。远端附注tag对象 `ba9fe6040e2a7b7f80fdd4a616b7dff54c2edd56` 指向该源码并含双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.78) 三附件API摘要与同一本地产物一致。执行 `C:/Software/apps/Microsoft VS Code/bin/code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.78/texscholar-0.9.78.vsix`，无force，exit 0；CLI、manifest及登记确认0.9.78、source=vsix、pinned，Node DEP0169警告保留。日志与真实argv/cwd/env/stdout/stderr/exit在 `D:/latex-writing-checks/review-efficiency-20261122/AH-delivery-*`；预期404与旧红例保留。未操作真实论文或宿主登记，未重载/重启；活动宿主是否加载未知，待总控独立核签。

AH3发行预核：0.9.78本地及远端tag不存在，远端master仍为ab1b97948ddd4fdacbce5a36afa7cbba78615ef9，输出目录不存在；Release API返回预期404、真实exit 1。实际argv/cwd/环境/stdout/stderr/exit保留于 `D:/latex-writing-checks/review-efficiency-20261122/AH-delivery-preflight`。复用总控已审核的AH1–AH2/R1证据，不重复功能/UI组，不触真实论文或默认pipe，暂不重载或重启。

`AH-delivery-checks` 在AH专属根与非默认endpoint核FakeHost、0.9.78/MCP版本及运行/源码测试入口闭包，资格exit 0；MCP两项与发行工具13项均exit 0。各实际Python子进程加载sitecustomize并记录隔离根、FakeHost、私有endpoint及argv，真实stdio/CLI子进程的registrations和project路径均在隔离根。发行工具组的模拟网络读取重试文字是夹具输出，非真实GitHub请求。完整argv/cwd/env/stdout/stderr/exit保留对应目录。

AH-R1（总控审核返修1，待复审）：总控 `controller-ah-accepted-dependency` 以真实MCP场景为历史已接收依赖补 `accepted_option=A` 后复现原错误，exit 1；真实109/110只读元数据也有该字段。原因是 `ai_context` 在判断旧依赖摘要前先调 `payload`，它会投影已选方案。现先读取并校验不可变span、已选方案身份，再仅对符合原摘要条件的旧依赖给出明确不可用说明；其他情况仍走原payload与proof保护。对于有完整proof的已接收旧单方案，`payload` 的可见after不能再次作为原始候选投影，现从同一经身份校验的不可变span读取原方案，避免重复投影；多方案仍使用原方案数据。

`AH-R1-check1` 在新已接收单方案有效proof回归中暴露重复投影，exit 1；`AH-R1-check2` 首次局部修正仍传入已投影payload，exit 1；两次原始记录保留。`AH-R1-check4` 两项最终定向exit 0：真实MCP/stdin子进程和Server.call覆盖无proof依赖的已选A/B/C、无效选项拒绝、同编号返修保存回读、显式历史／活动项／暂留及坏manifest继续拒绝；有proof的已接收单方案及选择B的三方案正常投影。实际子进程正向FakeHost、专属测试根和非默认endpoint证明与argv/cwd/env/stdout/stderr/exit在 `D:/latex-writing-checks/review-efficiency-20261122/AH-R1-*`，复用AH-check8未受影响17项，不重复UI或功能全组。未运行真稿MCP或修改真实论文／登记，不重载或重启。

AH1–AH2（返修0，待总控最终审核）：`read_context` 在读取所选回复时递归展开历史依赖；旧的已接收／拒绝项可以没有候选迁移映射，但项目已标记迁移完成，旧候选含机器注释时会触发精确资料缺失，连带阻断当前回复。只读核真实元数据：相关回复依赖109、110、111分别为已接收、已接收、已拒绝，均有旧注释、无映射及未决／暂留批注；相关8项当前proof、manifest、原对象SHA及跨版来源按现有project规则核对通过。不能仅凭元数据证明用户每次调用的唯一原因，未在真稿运行后端。`AH-red1` 用独立外置项目经实际MCP Server.call复现原报错，exit 1保留。

现仅对未被直接请求、无未决／暂留批注且完全无映射记录的已决定旧依赖，返回编号、决定和旧候选不可用说明；要现稿时按范围读取保存正文。不投影不明旧注释、不隐藏被显式请求的缺失proof；活动项、已登记但损坏或缺项的manifest仍拒绝，历史版本也不得未经proof泄出旧注释。新项目迁移完成后新建含旧机器注释的候选在保存前明确拒绝。外置状态迁移预览明确说明它只处理内嵌转外置，不是修复候选资料的入口；原迁移及接收保护保留。

`AH-check8` 最终定向17项exit 0：实际MCP stdio子进程及Server.call、两组问题和正文／回复关联、同编号隔离返修后回读、未选项与正文不变、旧批注历史版本、已迁移候选与旧proof保留、已决定依赖摘要、直接历史／活动及暂留项缺proof拒绝、损坏清单／方案来源拒绝、合法内嵌迁移预览和准备、同步与过期决定保护；跨版携带和选区投影的既有单测同组通过。合成夹具中的表注／结论文字不代表真实科研结论。`AH-check1`、2、3、4、5、6、7分别exit 0；首个红例、每次真实argv/cwd/相关环境/stdout/stderr/exit及每Python进程FakeHost、AH隔离根、专用非默认endpoint证明保存在 `D:/latex-writing-checks/review-efficiency-20261122/AH-*`；真实stdio子进程另核专属registrations位于测试根。早期只读rg误猜`src/review_store.py`、`src/review_test_support.py`及Windows通配路径失败后改用实际路径，非产品测试。纯后端调整，无UI变更，不重新截图；未运行真稿MCP、未实际迁移／返修／接收，未实测全部历史状态；未重载或重启。

总控AG3独立交付核对通过：本地/远端附注tag对象9fd00fe48de22ced8703dce4a65d640b579cf2fd、构建目标88503d18d19934d9e6df5e79418fd2c9c334b40f及注释双包摘要一致；controller-ag-release-meta.py实际读取正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.77，exit0。原始API/argv/cwd/退出及结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ag-release*；发行检查/唯一构建/同包安装在AG-delivery-*，预期404及Node DEP0169警告保留。复用已核AG-ui12顶部按钮/命令面板/单条选择实操及有效局部验证，不重构建/安装/功能UI或包后冒烟；plan/index/execution集中结案。未发送AI或操作真实论文/登记，暂不重载/重启，活动宿主加载未知，无在途。

AG3发行执行：0.9.77 唯一构建源码 `88503d18d19934d9e6df5e79418fd2c9c334b40f` 已普通推送并fetch核一致；`AG-delivery-build` 一次构建exit 0。`D:/GitRepo/texscholar/dist/v0.9.77/` 内VSIX SHA256 `d4a1ccfb4c2e5cbd7726596cd166e6f1c37dbe4ab60e4290e7abf33277cb4b1d`、源码包 `64bde1f5de23081a543475e85d338e03df57dbefd1de432e36edc0279e30a7b8`、SHA256SUMS `9cb9b89e1cfc3324092c11a7a56de904d7604f8a6039cae08c99c5389d882cc9`。远端附注tag `9fd00fe48de22ced8703dce4a65d640b579cf2fd` 指向构建源码并含双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.77) 三附件API摘要与同一本地文件一致。同一VSIX执行 `C:/Software/apps/Microsoft VS Code/bin/code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.77/texscholar-0.9.77.vsix`，无force，exit 0；CLI、manifest及登记均确认0.9.77、source=vsix、pinned，Node DEP0169警告保留。日志与真实argv/cwd/env/stdout/stderr/exit在 `D:/latex-writing-checks/review-efficiency-20261122/AG-delivery-*`，预期404及所有历史失败保留。未操作真实论文或宿主登记，未重载/重启；活动宿主是否加载未知，待总控独立核签。

AG3发行预核：下一版本0.9.77，本地及远端tag均不存在，远端master为ac58e6a3319a8d0fd0cf65295502cc3d12ccdf70，输出目录不存在；Release API返回预期404、exit 1，原始记录在 `D:/latex-writing-checks/review-efficiency-20261122/AG-delivery-preflight`。`AG-delivery-checks` 在独立根、每个实际Python进程加载sitecustomize核FakeHost、隔离根和专属endpoint；版本/MCP及构建运行与测试入口闭包资格exit 0，MCP两项与发行工具13项exit 0，实际子进程身份及参数保留child-proof。复用AG1–AG2有效功能及真实界面证据，不重跑性能、清理或产品组；不触默认pipe、真实论文及用户窗口，不重载或重启。

AG总控最终审核通过，返修0，实际Git冻结ac58e6a3319a8d0fd0cf65295502cc3d12ccdf70（交包消息的其他提交号非实际基线）。核完整diff和命令贡献/注册、冷/已有页与草稿/导航、选择交接调用链，复用AG-check7十项exit0。以AG-ui12补齐资格后的最终证据为准：正常Development实际package/main/inline链，鼠标点击长候选首屏顶部按钮并选一条旧批注、生成只含该要求及按现稿指引的附件；命令面板真实搜索同名产品命令并选择审核项，保留未保存候选草稿。host/observer/outer exit0，Default及前中后HWND855866不变，state/正文不变；每实际backend由--project在child核AG根/FakeHost/私有endpoint，11个backend PID加seed PID与child记录一致。原run/host/done/观察器/附件及proof在AG-ui12；截图ui-dfb09d9b7fa74dd0b6ee0e83b38834dc.png、ui-aae4dfe90e094dbca9ae232b18e42450.png、ui-1e92eb3d302248f68ae53bfc84e08f97.png逐张实看。当前三份UI实现与被测副本一致。Codex添加、版本检查、无关服务/LaTeX Workshop为隔离桩，不代表真实AI执行。总控首次按单一stdout.log/host.js猜路径读取missing，随后按实际目录读取分命令日志与观察器；均只读缺失，不是产品测试失败。无新阻断，不重复功能/UI，待AG3。

AG1–AG2（返修0，待总控最终审核）：用户要求“这次要实际确认顶部能看到按钮，命令面板也能搜到，点击后能选中旧批注适配，没问题再发布安装，暂不重载或重启。”原AF入口只在长内容后的批注区且没有独立命令；`AG-red1` 对顶部和manifest的缺口为exit 1，用户截图也显示首屏无入口。现两种模式顶部固定“适配旧批注”，命令面板同名命令选择真实项目及待审项，进入当前项批注管理并清空原选择；无要求／无需适配有明确提示。复用AF状态及精确行交接，不自动发送、接受或关闭；同项入口避免重新发送整个内容以保护未保存草稿，较新显式导航使待投递入口失效。

`AG-check7` 在独立fixture运行10项定向JS，exit 0；覆盖冷打开、同项草稿不重发、选择项目而非活动编辑器、取消、状态／批次变化拒绝、后续导航优先、空状态及既有精确交接／同步保护；完整argv/cwd/环境/stdout/stderr/exit在对应目录，复用AF及R1的状态和后端有效验证。`AG-ui9` 用正常Development与实际package、main、inline注册链，在隔离论文准备超过3000字符的候选；私有未切桌面真实鼠标点顶部按钮、勾选一条此前要求并准备附件，键盘在命令面板搜索并选择同名真实命令再选择审核项，段落／问题模式均见顶部入口；检查附件只有所选要求和按现稿指引，未保存候选草稿经同项命令后字节未变，保存正文和state不变。host/observer/outer均exit 0；Default输入和前中后前台HWND 855866不变且宿主不在Default。截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-3cc7d9a441674bed8496fdb57c198d11.png`、`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-6035fd5167874055b4e0de763f1a11db.png`、`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-6eb9f6fbe8ec434184945e61bc08998f.png` 已实看。实际Codex添加上下文及版本检查为隔离桩、无关服务及LaTeX Workshop依赖为夹具；未执行真实AI，结果不是AI完成适配。AG-ui9的sitecustomize只在HostSession构造时核根，不能证明所有只读Python子进程均核根；该轮不作完整资格通过。已由同源码AG-ui12每实际backend child按--project核根及FakeHost/私有endpoint，并核11个backend PID加seed与12个child记录一致补齐；实际host桥亦为独立pipe/journal。

`AG-ui1` 因Development真实依赖未安装无法激活并手动关闭隔离窗口，outer exit 1；`AG-ui2` 依赖桩后夹具根路径错误，outer exit 1；`AG-ui3` 命令搜索观察器匹配超时、`AG-ui4` 观察器过早输入未进入搜索框，均outer exit 1，源与state未变；修正观察器后`AG-ui5`及长候选`AG-ui6/7/8`成功。过程和首败完整保留；未操作真实论文、真实宿主登记、默认pipe、用户窗口或真实AI，不删除、不重载或重启；未做发行。

总控AF3独立交付核对通过：本地/远端附注tag对象b7f368c44ccbeb085c35bbac10ac22fb7bc50859、构建目标33ded3f15048c5ed4688660029f53bf5f7da611d及注释双包摘要一致；controller-af-release-meta.py实际读正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.76，exit0。原始API/argv/cwd/退出与结果在D:/latex-writing-checks/review-efficiency-20261122/controller-af-release*，发行安装记录AF-delivery-*及资格首败/修正、Node DEP0169警告保留。复用AF1–AF2及R1有效证据，不重复构建、安装、功能组或包后冒烟；AF返修1，plan/index/execution集中结案。未操作真实登记/论文/批注、未发送真实AI或代作者接收；未重载/重启，活动宿主加载未知，无在途。

AF3发行执行：0.9.76 构建源码 `33ded3f15048c5ed4688660029f53bf5f7da611d` 已普通推送并 fetch 核一致；预核本地／远端tag及dist无冲突，Release API预期404 exit 1保留。版本/MCP、运行资源闭包、隔离MCP两项和发行工具13项通过；资格首败及修正见下文。`AF-delivery-build` 唯一构建 exit 0。`D:/GitRepo/texscholar/dist/v0.9.76/` 内VSIX SHA256 `60467bdb1299ee93a013568be41fe260d8c8bb89a5bfeb6ff42283c1237e93aa`、源码包 `0f022017c863f31f629506901047a0e097e0455143c0f4dda4917ca28f453dd4`、SHA256SUMS `093a4c95303e962129c2ee56db03a4b5754266850ab0951a30a8472c3c61002c`。远端附注tag对象 `b7f368c44ccbeb085c35bbac10ac22fb7bc50859` 指向构建提交并含双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.76) 三附件API摘要与本地一致。同一VSIX安装 exit 0，CLI、manifest与登记确认0.9.76、source=vsix、pinned；Node DEP0169警告保留。日志在 `D:/latex-writing-checks/review-efficiency-20261122/AF-delivery-*`。未操作真实登记或论文、未重载或重启，活动宿主加载未知，待总控核签。

AF3发行前检查：`AF-delivery-preflight` 本地／远端0.9.76 tag及发行目录无冲突，Release API预期404 exit 1保留。`AF-delivery-checks` 资格断言误以 `mcp_test.py` 完整文件名检查 `scripts/check.py`，实际入口为模块名 `mcp_test`，故资格 exit 1，未启动后续测试；`AF-delivery-checks2` 核真实文件及模块名，实际子进程正向验证FakeHost、AF专属根与endpoint、版本及运行／测试入口闭包，资格 exit 0；MCP两项和发行工具13项 exit 0。首败及准确argv/cwd/env/stdout/stderr保留，不重跑AF功能/UI组。

AF-R1返修（总控审核发现，AF返修1）：原 source_stale 标记描述旧选区失效，但客户端把它也用来否定新候选的有效 fulfillment，故源已同步后真实返修仍显示需要适配。现保留该旧标记与关联限制，只按当前源匹配、所保存候选及精确映射核验新结果；fulfillmentText 同步显示真实说明，源再次冲突或同步、候选再次改动仍不显示失效结果。`AF-R1-red` 初夹具让正文与候选修改重叠，正确被 sync_block 拒绝 exit1；修正夹具分别修改独立范围后 `AF-R1-red2` 真实隔离后端成功，旧客户端失败 exit1。`AF-R1-proof` 用相同后端数据及实际源草稿值，baseline 客户端 exit1，修后 exit0。`AF-R1-check` 真后端完成原文选区批注→保存修改原选区并同步→source_stale 保留→新候选精确 fulfillment→再次候选修改及正文修改、同步；将四个实际 inspect 结果送真实客户端状态/说明函数，当前映射显示待审核及部分说明，候选再变／源冲突／再同步均需重新适配，backend/client/workbench exit0。`AF-R1-check2` 更新后的客户端持久回归通过；`AF-R1-check3` 再以真实后端保留 source_stale 且批注仅存 previous_feedback 的新映射，实际客户端显示待审核和部分说明，后续候选修改、源冲突和再同步均失效，backend/client exit 0；`AF-R1-check4` 复用上述真实数据验证最终客户端并补未保存正文草稿不展示映射说明，client及两个定向工作台测试 exit 0；业务Python子进程正向核 FakeHost、AF专属根及非默认endpoint。复用原 AF-ui5 正常Development实点截图，未重复UI组，未操作真稿／真实登记／默认pipe／用户窗口，不重载或重启；全部日志及首败在 `D:/latex-writing-checks/review-efficiency-20261122/AF-R1-*`，待总控复核。

AF1–AF2：审核项按当前数据显示“已关联当前内容”“需要重新适配”“适配结果待审核”。可靠关联仅对原始正文或具体方案的完整来源与当前内容完全相同、原范围和原文匹配的批注建立，不按重复文字搜索；问题／译文来源不以文字猜配。候选映射必须匹配批注身份、版本和原文，以及当前方案、合法范围、选区、状态和非空说明；源冲突或相关未保存草稿不冒称已适配；旧基准不能直接关联现稿。暂留和非普通返修用途单独保留，不冒称正文处理。两种工作台共享当前项批注；单条“按现稿适配”复用精确行与既有批次、版本、状态摘要检查，只准备该条附件。提示说明对应候选真实存在时按 fulfillment 契约保留部分／作者／证据状态，不自动发送、接受或关闭。此前仅存 previous_feedback 的未决要求也可按原身份建立 fulfillment，不迁移来源或新增持久状态。

定向 `AF-check1` 两项旧有MCP通过；`AF-check2` 两项MCP、三项工作台和一项交接通过；`AF-check3` 原文完整不变时旧范围关联、候选其他内容变化即使同片段相同也不关联通过。`AF-check5` 三项中两项通过，新 previous-only 夹具第一次未改候选触发 No content change，exit 1 原日志保留；改夹具生成真实新候选后 `AF-check6` 该项通过。`AF-check8` 五项覆盖映射越界／源变化／草稿／暂留／非普通用途、问题译文身份、同版刷新及精确交接；`AF-check9` 交接提示、所选旧身份与并发版本／批次变化保护通过。Python业务进程经sitecustomize正向核AF专属根、FakeHost和专属endpoint，不接默认pipe。完整 argv/cwd/环境/stdout/stderr/exit 在 `D:/latex-writing-checks/review-efficiency-20261122/AF-check*`，未运行旧性能／清理全组。

`AF-ui2` 正常Development私有未切桌面真实鼠标点段落审核单条入口，`AF-ui4` 同环境实际切问题审核再点该入口；后者host/observer/outer均exit 0，输入桌面Default且前中后前台HWND 4983878相同，隔离源码与state不变。截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-1db8a61b5d124fe8876fad5e54952312.png`、`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-9da74f9d1e5a4fd5a551ba7a02fdcd3d.png` 已实看，显示需适配、单条按钮与部分映射待审核及附件。实际 Codex 添加上下文和版本检查为隔离命令桩，翻译/备份为夹具，保存后的映射由夹具准备，未运行真实AI；fixture package仍为0.9.62，不表示实际安装版本。`AF-ui5` 在最终模式节点移动修正后真实鼠标往返切换问题／段落，再在问题模式点单条入口，host/observer/outer exit 0，Default输入及前中后前台HWND 4130936不变，截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-57d764eecd3a4556a163f29397e1f17d.png` 和 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-4cb8b2d9b71e4e6397d5467a3d496a0e.png` 已实看。`AF-ui1/2/3` 为实现过程有效证据，真实日志保留。未操作真稿或真实登记、不重载或重启，AF返修0，待总控审核。

总控AE3独立交付核对通过：本地/远端附注tag对象72cd154dd307a2d1cfc8b91694e216fba1d173a0、构建目标3503fdd2d822aae3f8c83df55ab9498beabaafe5及注释双包摘要一致；controller-ae-release-meta.py实际读正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.75，exit0。原始API/argv/cwd/退出/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ae-release*；原发行安装日志AE-delivery-*、build/安装exit0及Node DEP0169警告保留。复用AE1–AE2有效局部/UI，不重复构建/功能组/包后冒烟；AE返修0，plan/index/execution集中结案。未操作真实登记或稿件/批注，未发送真实AI或作者接收，不重载/重启，活动宿主加载未知，无在途。

AE3发行执行：0.9.75 构建源码 `3503fdd2d822aae3f8c83df55ab9498beabaafe5` 已普通推送并 fetch 核一致；预核本地／远端tag及dist无冲突，Release API预期404 exit 1保留。版本/MCP、运行资源闭包、隔离MCP两项和发行工具13项通过；`AE-delivery-build` 唯一构建 exit 0。`D:/GitRepo/texscholar/dist/v0.9.75/` 内VSIX SHA256 `7d735a7f8aa320dacfcbd0949299e601d19cb02f05152c933bb66e3ea34c05ab`、源码包 `8e48498c954081e4c54fbc0504f79779330b8835933485a36c150613d9410bd2`、SHA256SUMS `577b9c7f199863e152e3369ec39baa600b14545f0a6d3a54c6560be62acabfc9`。远端附注tag对象 `72cd154dd307a2d1cfc8b91694e216fba1d173a0` 指向构建提交并含双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.75) 三附件API摘要与本地一致。同一VSIX安装 exit 0，CLI、manifest与登记确认0.9.75、source=vsix、pinned；Node DEP0169警告保留。日志在 `D:/latex-writing-checks/review-efficiency-20261122/AE-delivery-*`。未操作真实登记或论文、未重载或重启，活动宿主加载未知，待总控核签。

AE1–AE2 实施：命令面板显示既有“核对并恢复审核宿主登记”，原右键与人工确认保留。批注管理和选择显示当前内容／此前内容，精确来源版本、编号、选区及批次校验仍保留；所选旧批注交接要求先按需读取当前保存正文、候选和稳定块，旧偏移不套新文字，无法唯一定位时保留要求并说明，沿原编号返修、不自动接收或关闭。未修改真实论文、全局宿主登记及用户窗口，未发送 AI，AE返修0，待总控审核。

局部 `AE-check1` 所选旧批注身份与原偏移、无关批注和草稿不变、并发候选变化拒绝通过；`AE-check2` 现有当前批注与批次检查通过，均 node 定向 exit 0，完整命令和日志在同名目录。`AE-check3` 补并发批次变化断言时遗漏 LOCAL_LATEX_TEST_ROOT，夹具初始化报错 exit 1，无 Python 或默认管道调用；补齐专属隔离根后 `AE-check4` 对候选及批次在两次读取间变化均正确拒绝，exit 0。正常 Development 私有桌面 `AE-ui3` 真实命令面板搜索并选择，已到原人工核对弹窗并取消，截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-a32bdac2162946169c73e48484c67b07.png`、`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-9abc044413fe4212b537b696ae2fe1db.png` 均已实看；后续点击收起菜单内按钮的夹具错误导致观察器和外层 exit 1，不把整次记为通过。`AE-ui4` 同样未展开菜单而失败 exit 1，真实日志保留。更早 `AE-ui1/2` 弹窗观察器未匹配原生弹窗而 exit 1，未进行恢复；`AE-ui3` 仅在隔离 profile 使用 VS Code custom dialog 显示同一确认。

`AE-ui5` 正常 Development、专属 profile/pipe 和 CreateDesktopW 私有未切桌面，实际鼠标展开更多、选择一条此前批注并点“所选批注 → Codex”；列表显示此前／当前内容，生成附件保留原身份、未包含另一条批注，含当前正文重定位和冲突处理指引；实际源码和 state 前后字节相同。添加 Codex 上下文与版本检查是隔离命令桩，附件展示不代表实际 AI 发送；翻译／后台备份亦为隔离夹具。宿主/观察器/外层 exit 0，默认输入桌面和前中后前台 HWND 2100482 不变，截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-f83f176c497d482895f46b5ed1b2fce6.png`、`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-a136d8ad2dde47c6aec107dff005c464.png` 已逐张实看。每个实际 Python 业务子进程由 sitecustomize 正向核 FakeHost 和 AE 隔离根；UI 准备 argv 为 `C:/Python314/python.exe -B -X utf8 prepare.py`、cwd 对应 AE-ui3/5、PYTHONPATH 为该目录 support 和 extension/src，exit 0；启动 argv、相关环境、stdout/stderr、结果及所有首败保留在 `D:/latex-writing-checks/review-efficiency-20261122/AE-ui*`。未测试真实 AI 或实际登记恢复。

总控AD3独立交付核对通过：本地/远端附注tag对象ccb1717f00a0f1cd0c6ba61549bc791023fc78df、构建目标fbaf318bc6d576632fec7c1d850e2bc0c64215f2及注释双包摘要一致；controller-ad-release-meta.py实际读取正式Release API，三附件digest等于本地产物，manifest及source=vsix/pinned登记0.9.74，exit0。原始API/进程/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ad-release*；原发行安装日志AD-delivery-*，build/安装exit0及Node DEP0169警告保留。有效局部/真实UI复用，不重复构建/功能组/包后冒烟；AD返修1，plan/index/execution集中结案。未修改真实登记或论文、未接收146/147、不重载/重启，活动宿主加载未知，旧true仍需首次按原入口人工核对迁移，无在途。

AD3发行执行：0.9.74 构建源码 `fbaf318bc6d576632fec7c1d850e2bc0c64215f2` 已普通推送并 fetch 核一致；预核标签及目录无冲突，Release API 预期404 exit 1 保留。版本/MCP、资源闭包、隔离MCP两项与发行工具13项通过；`AD-delivery-build` 唯一构建 exit 0。`D:/GitRepo/texscholar/dist/v0.9.74/` 内 VSIX SHA256 `22822c9edc556ca621fa37f760c44edd299243b315fb390859b48ec9dd299446`、源码包 `9016e1bf95c260acb1263b4abf7e29df73d057fd2a2cce141ec65dbb35b51c37`、SHA256SUMS `7a7784667cd6f6d53761395aa86e91caf0d1180471a5c106cd871953a96d3482`。远端附注标签对象 `ccb1717f00a0f1cd0c6ba61549bc791023fc78df` 指向构建提交，含源码提交及双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.74) 三附件API摘要与本地一致。同一VSIX安装 exit 0，CLI、manifest及登记确认0.9.74、source=vsix、pinned；安装有Node DEP0169弃用警告。日志在 `D:/latex-writing-checks/review-efficiency-20261122/AD-delivery-*`；未修改真实登记或论文，未重载或重启，活动宿主加载状态未知，待总控核签。

AD-R1返修（总控最终审核发现，返修1）：`controller-ad-reserve-recovery` 独立隔离pipe的真实reserve在双宿主时被拒后，旧逻辑把未获资格的连接断开一律记为unknown，另一宿主正常退出后仍需人工恢复，原exit 1保留。现仅将完整、单条、字段及根路径有效且明确未获资格的reserve拒绝识别为已知业务连接；完整单条成功publish但尚未join的宿主按已持久身份追踪。空连接、无效/多条/不完整消息仍标unknown，已获资格及事务处理沿原保护。最终 `AD-R1-check4` 十项exit 0：两个真实宿主下Python HostSession专属pipe reserve被拒，state和正文未变；第二宿主正常退出后真实HostSession经显式调用恢复并精确完成原state/commit事务；发布未join宿主退出后按生命结束恢复；空连接、拒绝后附加不完整协议、非对象消息仍阻断并需人工核对；旧登记、跨宿主generation与待完成事务保护继续通过。Python子进程内正向断言AD隔离根及非默认专属pipe。复用原AD事务保留/真实UI及其余局部证据；未对用户稿或默认pipe操作。

AD隔离诊断：`AD-repro1` 两个独立Node进程及专属pipe/journal，首进程join/acquire后不leave退出exit 0，后继进程join后acquire因旧登记拒绝exit 1；不代表真实现场根因已唯一确认。`AD-repro2` 先使两个真实宿主join，再让broker进程异常退出，原第二进程收到断线通知但仍活着；新broker重启时它尚未重新join，旧journal仍只是root→true，新宿主仍拒绝，三进程及完整argv/cwd/exit留存。旧格式缺少可追溯身份，当前唯一成员和pipe归属无法证明旧窗口已结束。总控裁定旧格式保留已有人工核对一次的入口，不基于时间或仅PID放宽；新格式应提供可核生命周期，未来自动恢复，不自动回放事务或接收。有效宿主限定为进入受控写入生命周期且已发布生命身份者，前置身份登记是新启动契约；未激活、无写入能力的其他窗口不要求枚举。已发布身份但未join时必须阻断写入；迟到join仍检查generation。未操作真实登记/稿件。

AD实现与局部验收：宿主先发布PID及进程持有的本机回环端口，再join并取得写权；旧生命身份的PID不存在且端口拒绝连接时才自动清除，PID或端口复用只会保守阻断。旧true需原人工入口首次核对并转为新登记；已知存活宿主、未登记连接、generation变化及损坏登记保持阻断，未完成事务仍需显式处理。`AD-check2` 20项中19项通过、1项测试夹具因等待断线事件竞态失败，Node子进程为结束自有挂起测试而停止，原exit 1及完整日志保留；修正夹具等待实际generation后 `AD-check4` 对该项exit 0。`AD-check5` 独立进程已发布但未join时broker退出，存活者阻断新broker，退出后恢复，exit 0；`AD-transaction1` 自动登记恢复前后未完成transaction和源码字节不变，业务FakeHost隔离子进程确认仍要求显式恢复，exit 0。`AD-check-dev4` 筛选意外包含真实Python客户端测试，实际使用专属pipe和隔离根未触默认端点，但当时未做子进程内正向断言；`AD-check-dev6` 与 `AD-check2` 的该用例已补实际子进程隔离根、非默认专属pipe断言并通过。资源闭包 `AD-resource1` exit 0。全部日志为 `D:/latex-writing-checks/review-efficiency-20261122/AD-*`。

真实UI `AD-ui3-seed` 与 `AD-ui3`：第一正常Development隔离宿主在专属journal将旧true核对迁移，随后模拟连接非正常断开并关闭其私有窗口；第二正常Development使用同一隔离论文与journal、独立profile启动，自动恢复后真实鼠标先验证未保存正文拒绝且内容不变，保存后精确项1、版本 `83fc45fb99e8868aba6b821058f4bd81d123f6f1026b87a884459f61bc272eba`、方案A接收并显示结果。每个业务Python子进程断言FakeHost类及AD隔离根；为验证真实宿主事务，该FakeHost夹具明确委托真实HostSession并固定AD专属pipe，proof记录该事实，不触默认pipe。两次外层/宿主/观察器均exit 0，两次CreateDesktopW私有未切桌面、Default输入及前中后前台HWND 6424344相同，私有桌面关闭；截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-e427c19e9707452fa419f626d348233b.png`、`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-d2eae2c20a9d4244999a1f236524434b.png` 和 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-23527a7298224749908930cb62a3c385.png` 已逐张实看。翻译/备份为隔离夹具，未操作真实146/147或用户窗口。`AD-ui1/2` 使用独立Node旧宿主的较早候选亦通过；macOS未实机测试。

总控AC3独立交付核对通过：本地/远端附注tag对象61741e5a4f88ec8198d8fc6eeaf4611a082cf9ac、构建目标f03c5442ef66389be17efa5313f5a53bb7c03df6及注释双包摘要一致；controller-ac-release-meta.py实际读正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.73，exit0。原始API/argv/cwd/退出及结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ac-release*；原发行安装日志AC-delivery-*、build/安装exit0及Node DEP0169警告保留。复用AC1–AC2有效证据，无重复构建/功能组/包后冒烟，真实146/147未改、具体拒绝原因仍未知。AC返修0，plan/index/execution集中结案；未重载/重启，活动宿主加载未知，无在途。

AC3发行执行：0.9.73 构建源码 `f03c5442ef66389be17efa5313f5a53bb7c03df6` 已普通推送并 fetch 核一致；预核标签及目录无冲突，Release API 预期404 exit 1 保留。版本/MCP、资源闭包、隔离MCP两项和发行工具13项通过；`AC-delivery-build` 唯一构建 exit 0。`D:/GitRepo/texscholar/dist/v0.9.73/` 内 VSIX SHA256 `39864273d51b83186590651dee4d6407b35af3b13f4fd4d89dd7cf923f3b9d25`、源码包 `2f3e85de820bf5ea14de72797f7c7d666caa0bcefdee709524322954a03ee839`、SHA256SUMS `f39473b0b94dffb9bc3aba9f07c77c841c077a869c359e3a850812bbc8711c6d`。远端附注标签对象 `61741e5a4f88ec8198d8fc6eeaf4611a082cf9ac` 指向构建提交，含源码提交及双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.73) 三附件API摘要与本地一致。同一VSIX安装 exit 0，CLI、manifest及登记确认0.9.73、source=vsix、pinned；安装有Node DEP0169弃用警告。日志在 `D:/latex-writing-checks/review-efficiency-20261122/AC-delivery-*`，未重载或重启，活动宿主加载状态未知；真实146/147拒绝原因未确定，待总控交付核签。

总控AC阻断接回：审当前3源码/测试diff和status/feedbackFor、接收guard调用链，读AC-client-probe9/green1/green2、AC-check2原始run/stdout/exit，实看green3截图；候选改动仅将共享反馈绑定可见操作、失效时回sticky全局区，未改接收/版本/脏稿保护。尚无最终通过或提交。只读核CodeSetup进程32332/6052仍存在；现无在途，全部租约由总控保留，待更新自然完成事件后将所缺正常Development真实鼠标验收交回原Terra，复用现有局部证据、不轮询或绕过更新锁。plan/index已同步当前阻断，真实稿未改。

AC进行中：真实日志只证明146/147对应版本发过接收类请求，未证明具体消息或失败原因；真实项目未接收或写入。仅读取两项当前对象的选项长度，146为6055字符/49个换行、147为6026字符/48个换行，具备长卡视口风险。已证可达同症状：`AC-client-probe9` 用真实Chromium客户端及工作台消息链模拟长候选与未保存正文保护，后端拒绝原因被加在长卡末尾，位置top 4574超出800高视口，exit 1；不能据此断言真实146/147同因。客户端现将消息放在可见操作旁，目标不在视口时回到顶部状态区；`AC-client-green1` 同场景top 379、exit 0，`AC-client-green2` 问题卡拒绝经真实客户端回到顶部状态区，`AC-client-green3` headless截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-3c6466daef574ddca48dcc5471cb5329.png` 已实看，不能代替Development验收。`AC-check1` 受影响JS 5项及真实隔离后端2项、`AC-check2` 未保存正文拒绝/保存后精确版本接收1项均exit 0；Python子进程通过隔离sitecustomize强制FakeHost及测试根。更早client probe1缺浏览器版本、probe2/4/6夹具未完整或被停止均保留，probe5/7诊断夹具问题，不冒称产品失败。

真实Development隔离桌面 `AC-ui-red1`、`red2`、`red3`、`red4` 未到host ready，未执行实际点击、未产生有效截图；`red1` 的等待观察器经核实为本轮自有进程后停止，外层exit 1。`red4` 详细日志明确 VS Code 报 `vscode-updating` 互斥锁被占用，等待后提示正在更新并退出，外层/观察器exit 1；系统现有CodeSetup进程未操作。red3输入桌面始终Default但前后前台不同，未采到隔离宿主窗口，不声称前台不变。根据用户不重载/重启约束，未结束更新进程或绕开互斥锁；待更新自然完成后才能执行规定私有桌面鼠标实点和截图验收。当前代码/测试和总控plan/index未提交，AC1–AC2未完成、无发行；无在途进程。

用户告知更新完成后按原方式重新尝试一次 `AC-ui-resume1`，实际日志仍显示 `vscode-updating` 占用，等待约31秒后 Code 报正在更新并退出；外层exit 1、观察器exit 1，host未ready、未执行点击、无截图。Default输入桌面和前后前台HWND 526756相同，但没有可采样的隔离窗口，不能当作UI通过。不再重复尝试、操作更新进程、解除互斥或重启用户窗口；全部检查和发行仍待满足此真实启动条件。

用户随后告知“好了”后恢复，`AC-ui-resume2` 更新互斥已释放、私有Development宿主启动，但观察器读中间结果文件时遇空JSON而失败，外层/观察器exit 1，保留原日志；改隔离夹具结果文件的发布方式后 `AC-ui-resume3` 宿主、观察器、外层均exit 0。专属profile/pipe及每Python进程FakeHost和隔离根核验，CreateDesktopW私有未切桌面、窗口不在Default，前/中/后输入桌面为Default且前台HWND均526756。真实鼠标点长方案接收：源码编辑未保存时显示清晰拒绝，状态/磁盘正文不变；保存隔离稿后再真实点接收，精确项1、版本 `466c42e490b1023e13fbf26bd890a7c4b186b1f8034510b6adabcd74bcf0293c`、方案A已接收，源码含完整A且无B/C，其他项批注不变。成功提示与自动转入下一项可见；翻译和后台备份在隔离宿主使用夹具/禁用。截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-95ae1953616e43b3b7a058771b2e5264.png`、`C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-07ddc56af9e3497fad0da0e2b126f330.png` 已实看保留，完整日志及源结果在 `D:/latex-writing-checks/review-efficiency-20261122/AC-ui-resume3`。真实146/147拒绝原因仍未证；未操作真稿或重载/重启用户窗口。待总控最终审核，未提前发行。

总控AB3独立交付核对通过：本地/远端附注tag对象、构建源码目标与注释双包摘要一致；controller-ab-release-meta.py实际读正式Release API，三附件digest等于本地文件，实际manifest及source=vsix/pinned登记0.9.72，exit0。完整API/进程/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ab-release*。原build/安装exit0及Node DEP0169警告保留，不重复构建/功能组/包后冒烟；AB返修0，plan/index和本执行尾集中结案，无在途。隔离首败默认管道尝试被拒、七项重复均保持真实记录；真实论文/备份/重试未操作，不自动重载或重启，活动宿主加载未知。

AB3发行执行：0.9.72 构建源码 `7e15b42feb336a6585630ab0fdc57db4725b81c4` 已普通推送并 fetch 核一致；预核本地/远端标签与 dist 不存在，Release API 预期 404 exit 1 保留。每个 Python 测试进程正向核 FakeHost 和隔离根，版本/MCP、运行资源闭包及 MCP 2 项、发行工具 13 项 exit 0。`AB-delivery-build` 恰一次构建 exit 0，产物位于 `D:/GitRepo/texscholar/dist/v0.9.72/`：VSIX SHA256 `5c3a855d2ac5765a68878b5485164d456419601fc6f00b16e821697b8ff849b1`，源码包 `20fc602e9a3f7e1cff2d3e3e7d695b1c2cb32e936a724a84f2a0599e9c249af0`，SHA256SUMS `057ba2628d8b44d9d4790674a006d9231bdf0fd07e2d76670c7ce5608536bf8f`。远端附注 tag 对象 `ecc935cdd5c53ad70204dfc46d5d276a8b16129a` 指向构建 commit，注释含源码及双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.72) 三附件 API 摘要与本地产物一致。`code.cmd --install-extension` 安装同一 VSIX exit 0，CLI、manifest 与登记确认 0.9.72、source=vsix、pinned，输出 Node DEP0169 弃用警告。真实 argv/cwd/exit 和日志在 `D:/latex-writing-checks/review-efficiency-20261122/AB-delivery-*`；未重载/重启，活动宿主加载状态未知，待总控核签结案。

AB1：只读历史日志中源码变化与旧未归属提交失败分别对待；最新现场保存状态 idle，不称当前正失败。`AB-red1` 在隔离 bare 仓库经实际自动队列、真实 Python 快照及 Git 注入保存，复现 `备份期间源码发生变化：main.tex`，exit 1，远端仍为旧内容。根因是捕获后校验发现并发写入会直接将该次自动任务标记失败，单次后台写入未必再产生保存事件。现仅对提交前确认为源码变化的结构化错误重取文件和重新执行一次完整检查；二次仍变化则保留可见失败，真实后续保存仍经原队列处理。提交、暂存、远端历史、writer 与其他错误保护不放宽。`AB-green1` 首次修后实际备份成功但断言因 Python Windows 换行与预期 LF 不符 exit 1；改夹具使用明确字节后 `AB-check1` 八项中七项通过、总体 exit 1，旧格式夹具因遗漏 test-support 的 PYTHONPATH 尝试默认 host 管道，被拒绝并报宿主资格失效，未提交正文；该错误配置未触真实论文，但不称隔离成功。`AB-check2` 启动前核 FakeHost 后八项 exit 0，已在总控停止重复要求送达前启动，包含重复的七项；`AB-host-proof1` 单独补验旧格式夹具，隔离 sitecustomize 在每个实际 Python 子进程启动时强制核 FakeHostSession 与 AB 测试根后通过，exit 0。覆盖真实隔离 Git 快照变化后新字节推送、范围外暂存、二次变化明确失败、hook 后新编辑、保存事件队列、writer 等待、hook 失败及远端推进/分叉。首败及实际 argv、环境、stdout/stderr、退出码保留在 `D:/latex-writing-checks/review-efficiency-20261122/AB-*`。无真实备份、清理、性能组、用户窗口或界面布局改动；未构建发行。AB返修0，待总控审核。

总控AA3/Z3独立交付核对通过：本地/远端附注tag对象、构建目标和注释双包摘要一致；controller-aa-release-meta.py实际读取正式Release API，三附件digest与本地文件一致，实际manifest及source=vsix/pinned登记0.9.71，exit0。完整API/进程/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-aa-release*。原构建与同包安装exit0、Node DEP0169警告保留；没有重复构建/安装/功能组或包后冒烟。Z返修1、AA返修0，共同交付完成，plan/index及本执行尾集中结案，无在途。未重载/重启，活动宿主加载未知，需用户自行重载目标VSCode窗口启用；真实论文/批注未改。

AA3/Z3 发行执行：0.9.71 构建源码 fe682e464f562f5a5a02281243de40fd5bc9489a 已普通推送并 fetch 核一致。版本预核本地/远端标签和 dist 不存在，Release API 预期 404 exit 1 保留；隔离资格及 MCP 2 项、发行工具 13 项检查 exit 0。`AA-delivery-build` 唯一构建 exit 0，产物位于 `D:/GitRepo/texscholar/dist/v0.9.71/`：VSIX SHA256 `3fa72eb25d3bddabb43e3d8424104182a8bb5bd10714c8f082f648fd7ed8d354`，源码包 `f3cab0f6e16874ff73a3935d5687a1dc1978ee76ce553bf3d41f0b1010c65152`，SHA256SUMS `e4e3dca5427b74c8b09eca8d7a3b25eede9a17efb72145a4cb5d29972478e152`。远端附注 tag 对象 `35f96bdfb2da5ea4d13f5c025a756d59b279ef2b` 指向该源码 commit，注释记录源码及双包摘要；正式 [Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.71) 三附件 API 摘要与同一本地产物一致。`code.cmd --install-extension` 安装该 VSIX exit 0，CLI、实际 manifest 和登记确认 0.9.71、source=vsix、pinned；CLI 输出 Node DEP0169 弃用警告。日志及真实 argv、退出码保留于 `D:/latex-writing-checks/review-efficiency-20261122/AA-delivery-*`。未重载或重启，活动宿主加载状态未知；总控交付元数据核签和结案待完成。

AA1/AA2：新增 TeXScholar 活动栏原生容器和常用功能 TreeView，沿真实激活入口注册，复用现有图标、审核工作台/论文评论/批注管理、论文助手、背景/个人提示词、环境检查和更新命令；原底部容器与状态不移动。论文评论快捷项调用原审核初始化，缺少 TeX 项目时提示先打开论文文件夹；无项目时仍可打开侧栏和运行环境检查。`scripts/build.py`/`scripts/check.py` 纳入运行模块及测试。`AA-check1` 七项定向 exit 0，未运行旧性能用例。`AA-ui2` 正常 Development 通过真实 main 激活新视图与原审核，私有桌面中鼠标点活动栏图标、工作台快捷项、论文评论快捷项和旧批注，宿主/观察器/外层 exit 0，Default 前中后 HWND 1706472 不变；无关自动服务在隔离宿主中用桩关闭，翻译为本地夹具。侧栏截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-01d3dbc3ac5a425f9704899ec71a4946.png`、复用底部截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-76cdb993e77146969f6071e360ee7693.png` 均实看。`AA-ui-empty` 首次因观察器要求原生隐藏 option 可见超时 exit 1，保留原日志；`AA-ui-empty2` 隔离空项目实际点击侧栏、论文评论提示和真实环境检查，宿主/观察器/外层 exit 0，前台/输入不变；截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-33580a77fe41431f8278d287464b43b7.png` 与 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-e203d380399b469e947deabd6ac2c2c3.png` 已看并保留。未逐项实操会读取个人资料、调用外网或启动 AI 的功能，沿原命令契约；不构建发行、不操作真实论文及用户窗口。

Z返修1：总控 `controller-z-latest-navigation` 真实复现旧 ready 队列覆盖后续显式打开，原 probe exit 1 保留。`show` 经原草稿切换许可后使旧待定位失效，同项显式打开也清除旧意图；后续目录点击仍以最新目标覆盖队列，ready 时继续核对批次与版本。`Z-R1-check1` 定向 5 项 exit 0，覆盖冷打开后先点 R1/1 再显式打开 R2/2 的实际 content.c.id、连续目录点击最后目标，以及冷开/关闭再开/旧身份拒绝；未重跑旧性能测试或原 UI。后续 AA 独立实施，Z返修1、AA返修0。

Z1：`Z-red2` 通过实际底部问题目录命令复现用户原错误“审核模式或批次已变化，请重新选择问题”，冷状态没有创建审核页；`Z-red1` 同路径先以未创建 panel 的断言失败。排查假设依次为冷状态未初始化、关闭后状态残留、问题或版本过期、ready 消息竞态；实测根因为 handler 直接要求已有 active，而保存的问题模式允许底部列表先于工作台存在，且新 panel ready 前直接 post 会丢定位。现先按列表已核 repo/owner/session/question/id/version 选取对应项，复用 openWorkbench；ready 后重验并投递精确定位，已打开页沿原校验与草稿保护。问题组、项和剩余批注复用原命令；无匹配或旧身份仍拒绝。

`Z-green1` 冷打开通过；`Z-check1` 两个受影响现有宿主/工作台套件共 97 项 exit 0，包含新增冷打开、关闭重开、问题组、剩余批注、过期身份与既有页回归；随后 `Z-check2` 定向三项 exit 0，补核跨仓库、owner、问题和批次/版本过期拒绝。`Z-check1` 完整既有套件意外包含原有 100 项宿主刷新性能测试并实际运行，未新增性能测试；此项不作为本次授权性能结论，事实和输出保留。`Z-ui1` 正常 Development 专属 profile/pipe、CreateDesktopW 私有未切桌面，真实点击底部旧批注后直接定位问题模式中第 5 项；宿主/观察器/外层 exit 0，Default 输入桌面和前中后前台 HWND 1706472 不变。截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-2f8d4790f51840b0a2372fd8431a72de.png` 已实看并保留；无真实稿/默认管道/用户窗口操作。新用户要求另增左侧活动栏快捷入口作为后续 AA 功能批，待总控更新计划和派单后实施，与 Z 合并一次新版发行；本批不提前构建或安装。

现任总控local/01a212c7-d736-7503-ab7a-9717a426fefb已按caveman实核Sol/high match/continue并接权，旧总控01a20811结束后已归档；唯一Terra和Y返修0不变。Y5已交回全部租约，无在途。

总控Y5交付元数据最终核对通过：本地/远端附注tag对象及构建目标、注释双包摘要一致；controller-y-release-meta.py实际读Release API，三附件digest与本地产物一致，manifest和source=vsix/pinned登记为0.9.70，exit0。原始API、argv/cwd/exit及结果在D:/latex-writing-checks/review-efficiency-20261122/controller-y-release*。安装原日志exit0伴Node DEP0169警告，未重装；Y1–Y4和总控独占组合复用有效证据，不重复功能组或包后冒烟。plan/index/execution集中结案；未自动重载/重启，活动宿主加载状态未知，真实旧复制摘录未自动转换，须明确来源映射后处理。

现任 local/01a21288-5815-7312-b496-006ade07bede，Terra 6.1/high 实核 match/continue，tier priority；Y 返修 0。Y 起点 ededb5e0c0be2b20ba4c8dc0dd7e51757754ad44 与 origin/master 相同，计划和索引已有总控支持改动。真实论文、P、默认管道、MCP及用户窗口受保护；Y1–Y4 完成并审核前不构建或发行。

Y5 同包交付：预核 v0.9.70 本地/远端 tag 不存在、Release API 404、目标 dist 不存在；隔离专属 FakeHost/pipe 的 package/MCP 版本一致检查、MCP 两项及发行工具 13 项 exit 0，运行清单、源测试及 sty 内容类型已核。构建输入提交 `f4e16532bdf751fffd49529227f0b6044138d331` 普通 push/fetch 后 `scripts/build.py` 恰一次 exit 0。VSIX SHA256 `7d5ff0f6fcc5b33a1d193b47badd999fb763d565e265f16153a4757fa6d35a6b`，source.zip SHA256 `b7a30cbc956a41e92995a252f5e982a13274c0c687942fbfec3849ff06cb999c`，SHA256SUMS.txt SHA256 `d127557927378edd97e577872adbb90d27adf1ddea41a9f4e20d03c3ad01dfce`；产物在 `D:/GitRepo/texscholar/dist/v0.9.70`。远端附注 tag 对象 `c557c335e978a5e8ab1644cf89634975472e6c96` 指向该构建提交并记录双包摘要；[正式 Release](https://github.com/zlinkw/texscholar/releases/tag/v0.9.70) 非 draft/prerelease，API 三附件摘要与本地一致。使用 `code.cmd --install-extension` 安装同一 VSIX exit 0，CLI 版本、实际 manifest 和登记 `source=vsix, pinned=true` 均为 0.9.70；安装仅更新登记，不表示活动宿主已加载。命令、相关环境与输出见 `D:/latex-writing-checks/review-efficiency-20261122/Y-delivery-*`；未包后冒烟、删除、操作真实论文/用户窗口或重载/重启。发行元数据和本执行尾留总控集中收尾。

Y1 隔离探索：`D:/latex-writing-checks/review-efficiency-20261122/Y-tex-probe1` 至 `Y-tex-probe8` 使用 TinyTeX pdflatex 和合成文本，均 exit 0，但 probe1–4 未产生页面，不能算功能通过；probe5 产生 PDF，提取发现行尾注释后的下一行丢失。probe6–8 调整重扫描换行后提取到下一行，空格显示及其他 TeX 结构与副作用仍未验证。日志保留原始 stdout/stderr、实际命令和退出码；PDF 提取另用工作区依赖 Python 的 pypdf。此为探索，不是 Y1 验收，尚无产品源码修改。

Y1 实现与局部验证：最小 `texscholar-excerpt.sty` 读取论文内正文文件和固定块，引用处独立分组，恢复非页码计数器并屏蔽重复 label/目录/锚点；按原生 TeX 源读取，引用嵌套、路径异常、缺源、缺块、重复或损坏标记报错。`review_excerpts.py` 为消费者提供有序解析和当前源解析；运行资源纳入构建清单。首次 `Y-checks1` 的像素对照 exit 1，发现空行段落被合并；修正重扫描末行字符后，最终 `Y-checks4` 实际 pdflatex 禁 shell escape 两遍及 pdftoppm 逐像素对照 exit 0，覆盖正文词间空格、注释后续行、空段、公式、颜色、引用、文献引用、图表、中文及空格来源路径，核计数器恢复、无重复 label 而 citation 保留。`Y-multi3` exit 0 覆盖多源顺序与同源红蓝独立样式；`Y-negative3` 六种缺失、重复、损坏、嵌套及越界错误均以非零和块身份可见失败；`Y-python2` 四项 exit 0。完整实际命令与原日志在 `D:/latex-writing-checks/review-efficiency-20261122/Y-*`；未触真实论文，后续受保护写入、双模式审核和导出尚待完成，不能把 Y1 局部结果当整阶段完成。

Y1 提交 `5fbe80cbe03a9663aa1a171f2206150c36dfa6d3`，普通 push 后 fetch 核 HEAD 与 origin/master 相等。Y2 加入显式来源预览、精确转换批准、MCP 写入/查询、无关联猜配的引用身份状态、解释编辑保护、未决候选锚点维护和支持文件同宿主事务创建；支持嵌套回复入口相对项目根路径。`Y2-mcp1` 首败为夹具把实际 CRLF 当 LF；`Y2-mcp3` 首次暴露转换时丢失标记前换行，已修；`Y-checks5` 新根路径检查使用了不存在的 TeX 变体而失败，已修。最终 `Y2-mcp8` 七项、`Y2-host3` 十项、`Y2-regress2` 九项均 exit 0，MCP 预览与应用经隔离 STDIO 进程及 FakeHost，宿主事务另测真实 JS 边界及脏缓冲/恢复；`Y-tex-nested1` 嵌套目录独立 pdflatex exit 0。最新资源的 `Y-checks6`、`Y-multi4`、`Y-negative4` 均 exit 0。实际命令与完整日志保留在对应 Y 路径；尚未完成真实 Development UI、审核渲染、投稿导出和生命周期。

Y2 提交 `50115db6b8389e352e7bbf702d663b5c7b4be2f` 已普通 push/fetch。Y3 审核两模式显示已保存正文摘录及文件/块身份，来源变化刷新且不重置解释草稿；来源失效阻止接收。PDF 从同一快照取引用，默认显示已保存源，选择正文候选时改用该临时版本；正式源码预览不带候选。`Y-final-check1` 实际 PDF、解析及旧消费者八项与 JS 95 项 exit 0。`Y3-ui2` 首次发现初始卡片消息漏传摘录，已修；`Y3-ui3/4` 夹具用首个通用 CSS 选择器误选隐藏空卡，观察器 exit 1，`Y3-ui4/debug.json` 已证明实际卡数据和 DOM；`Y3-ui5` 专属 profile/pipe、私有未切桌面 Development 宿主/观察器/外层 exit 0，Default 前中后 HWND 68312 不变；段落截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-ae34cffe0f0d45d1bccf64f112b0465b.png` 已看。`Y3-ui6` 问题模式滚动到回复摘录截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-d777e91945ce4935b547ff14da95dec8.png` 已看，宿主及观察成功，但外层退出时枚举空桌面返回 false/错误码 0 而 exit 1；不当作外层通过，隔离保护以 ui5 完整通过结果为准。截图均保留，未操作用户窗口或真稿。

Y3 提交 `ccb68cbd011888d3c041918029523bb963603950` 已普通 push/fetch。Y4 投稿副本先对同一读入快照解析并展开引用，再移除定位标记，复制必要 TeX 支持并在展开处保留原计数器/label 隔离；工作稿不写入。自动 Git 备份发现引用时保留稳定块标记，并拒绝漏掉来源或支持文件的快照；私有 ZIP 备份/恢复携带正文和 sty。`Y4-export1` 首次独立编译因展开包装中 TeX 宏参数未加倍 exit 1，修后 `Y4-export2` exit 0；`Y4-final1` 两项 exit 0，实际 latexmk 编译并检查 PDF 提取内容，覆盖预览与正式版本分离、导出前后源不变、缺来源/支持拒绝、ZIP 恢复字节及新批次清 edits 后引用身份保留。未运行会删除文件的整组备份/PDF 测试，未执行 cleanup；跨进程、两个回复同源及精简后独立编译属于总控未重叠组合，尚待总控核验。

| 对照入口母集 | 状态与证据 |
| --- | --- |
| 问题身份、导航、未绑定、同名跨文件、目录筛选、前后与返回 | 正常：questionTable 按 id/file/quote 定位，questionEntries 含未绑定；目录与前后项保留。Q 总控 controller1 曾核同 ID 不同 file/quote 不串，M-open-ui-green 核精确项及返回入口。 |
| 原文 ABC、全文片段、TeX、插入删除、差异导航及方案对照 | 已修：卡片原文和方案可按真实片段精确选区；Q 的安全片段边界和数学测试复用。合理模式差异：差异前后定位及两方案对照通过“打开本项（段落审核）”使用原控件，M-open-ui-green 核可达。 |
| 推荐、summary/reason、fact_changes、范围、迁移意图、问题核对 | 已修：问题卡直接呈现推荐、取舍、事实依据与范围，草稿期间不误用旧信息；迁移意图仍是候选，核对不等于解决。M-evidence-impact、M-evidence2-ui。fulfillment 在打开本项后查看。 |
| 原文、候选、问题、中文精确划词；片段偏移；整项和方案批注；保存、编辑、取消、定位、历史、暂留、fulfillment；所选与全部交接和重试 | 已修：原文/方案/问题及中文跨卡精确绑定，暂存和保存并切换保留目标，变版本拒绝恢复；M-ui-green2、M-stash-final、M-switch-green，中文复用 Q/controller1。合理模式差异：历史、暂留、编辑/定位与 fulfillment 在打开本项后使用既有入口；共同返修、批注管理及交接/重试保留原入口与既有测试。 |
| 候选和原文编辑、预览、保存、接收；三稿和用途跨模式、问题、项、隐藏重开 | 已修：卡片编辑/预览经精确握手打开本项；跨问题/模式未保存批注可见且不换绑，M-open-ui-green、M-draft-ui-green3。Q controller1 实测候选草稿跨模式保留且不外发；原文稿、暂存和用途沿既有保护，M-stash-final、workbench 46 项。 |
| 单项预览、接收、拒绝、暂缓、恢复；当前问题和全部批选、隐含选择、共享项去重、过期及草稿禁用 | 已修：暂缓/冲突不能批接，暂缓不能单项接收，未保存稿禁批接，保留取消旧选择及打开后恢复；M-batch-green2、M-batch-ui2、M-deferred-unit、M-deferred-ui。批选按项 ID 存储、当前问题与全部分开；拒绝及恢复经明确打开本项，版本变更需重核。 |
| 0.9.62 自动/手动翻译、单卡、片段、全文、收起、缓存、错误、迟到和批注身份 | 正常：复用 Q 90/10、返修 45 和 controller1 跨模式/跨卡缓存、迟到与草稿；M-translate-ui 对本代最终共享渲染补测自动可见卡、隐藏卡不预翻译和手动收起后切全文仍关闭。未测实网质量。 |
| 全局 PDF、源定位、状态、错误、忙态、阅读位置、焦点键盘、窄窗口、配置及资料入口 | 合理模式差异：顶部 PDF/源定位指当前审核项，相关 title 明示；设置、资料、错误及忙态沿原全局入口，未访问真实 PDF 或稿件。普通尺寸截图已看；刷新后精确滚动位置、键盘完整路径及窄窗口未做本代独立实测，不能称已通过。 |

M1/M2 首批：正常 Development 私有桌面 M-ui-red1 实际 observer/外层 exit 1，问题卡原文和候选缺少精确选区入口；宿主 0，Default 输入桌面及前中后前台 HWND 25630512 不变、私有桌面关闭，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-2d48a23585bf4754876e47c88ad1a538.png 已看。改为问题卡原文、方案及问题文本使用共享 math 选区模型；后端按 session/问题/项/版本/侧/方案/视图和实际片段重新核对，片段范围映射原始 Unicode 坐标，未保存草稿不允许绑定；问题选区保留完整问题上下文。M-workbench-second 45 项 exit 0；M-ui-green2 宿主/观察器/外层均 0，隔离样本当前项 3 上为卡 1 方案 A 片段及问题原文实际划词保存，状态分别读回方案 A 精确 [16,20) 的 Midd 和原问题选区 Please；Default 及 HWND 未变，私有桌面关闭，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-f9bf63dc47ec463ab791668bd4280ff0.png 已查看保留。M-ui-green1 为前一实现的候选选区 exit 0，不替代 green2。日志 D:/latex-writing-checks/review-efficiency-20261122/M-*，完整命令和相关环境按 runner 保留。其余母集仍继续检查，尚未完成。

第二批：M-open-ui-red2 独立 Development 宿主实测点击问题卡“打开本项”后当前项已切换但仍停问题模式，段落深度审核和暂缓恢复未显现，observer/外层 exit 1；截图 ui-83a12396f11149948ba502067b4feed1.png 已看。原 M-open-setup-red 因临时脚本字符串边界写错 SyntaxError exit 1，未启动宿主；修正后 red2 才复现行为。现在按钮明确标为“打开本项（段落审核）”，沿既有精确 cardAction 握手核 session/问题/项/版本并受原切换草稿保护，成功进入该项段落审核，提示可切回问题模式；未绑定分支亦核确实未关联。M-open-unit 45 项 exit 0，M-open-ui-green 宿主/观察器/外层 exit 0，截图 ui-5062521929504b83bf18903810ff67d4.png 已看；私有桌面、专属 pipe，Default 输入桌面和前中后 HWND 保持，桌面关闭。截图在 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures，日志在既有 M-open-*。母集其余检查继续。

第三批：新增跨卡原文选区后，原暂存核对只拿当前项全文比较，导致目标卡无变化时片段批注草稿也被标为不能恢复。现暂存核对按原 session、精确问题、目标项/版本、侧/方案和实际片段重算，成功恢复后仍由原保存边界再次核对；目标版本变化则保留草稿并拒绝直接恢复。M-stash-final 执行 node --test src/review_workbench.test.js，46 项 exit 0，覆盖跨卡暂存、恢复、准确保存和目标版本变更拒绝；不改 UI 或后端文件，沿用相应已验覆盖。

第四批：检查保存并切换时发现原跨卡译文及新原文选区共用的 savePendingInputs 把目标包装当选区写给当前项，可能拒绝或错误绑定；已向总控提前报真实数据完整性风险，未触真实论文。M-switch-red 初次夹具缺 services.saved 报错，不作为产品缺陷；补齐后 M-switch-red2 exit 1，准确观察目标卡 2 被送到项 1。修复为使用已核 selected.target 与 selected.selection，原当前项处理不变；M-switch-green 46 项 exit 0，包括跨卡暂存恢复后“保存并切换”正确写卡 2 的精确选区，完整日志保留。

第五批：问题卡原先不展示段落模式已有的推荐、摘要/详细取舍、事实变化依据及范围；虽然可进入单项查看，直接做卡片决定时缺少关键信息。问题卡复用段落模式同一范围和事实格式，逐卡传该项证据，保留“科学结论未验证”与 unsupported 状态；该项有草稿时不展示旧事实或范围，迁移意图仍为候选意图。M-evidence-impact 对 workbench/math/inline 相关链 exit 0；M-evidence-ui 正常隔离宿主显示推荐、取舍、范围 exit 0；M-evidence2-ui 在同宿主对合成卡数据注入摘要、详细依据和数字变化/证据，实际 DOM 显示并注明未验证 exit 0，不称真实论文证据。截图 ui-f6ed63142a0b4d959cc48e4cc60c4868.png、ui-0e97cd8bee504621a85037c8b2996d42.png 已看；专属 profile/pipe、私有桌面及 Default/前台保护按对应 run-result 记录。

第六批：M-draft-ui-red 隔离宿主真实选中卡 1 片段并输入未保存批注，切换到另一问题后输入框仍有值但被移到隐藏段落区，observer/外层 exit 1；截图 ui-eed8dcaaea5044128b2210c370f6d756.png 已看。现保留唯一 composer 并在问题区设置可见停靠位，切换问题或模式仍显示原范围和草稿；问题变化时明确要求返回原问题或重新选择，未自动换绑；问题模式无选区时标明当前项。M-draft-ui-green 首次夹具在 CDP 全局重复声明 q，SyntaxError exit 1，不是产品缺陷；green3 exit 0，验证跨段落/问题与不同问题切换均可见、文字及原目标保留，回原问题后准确保存；截图 ui-33b9fd03eb1a45658b5ca57e9a022e67.png 已看。M-draft-final workbench 46 项 exit 0；私有桌面、专属管道和 Default/前台保护按 run-result 记录。

第七批：已选条目随后暂缓或定位冲突时旧批选只检查版本/方案，仍可能进入批量接收；M-batch-red 对真实选择判定 exit 1，已向总控提前披露风险。修复为选择判定与宿主接收前均拒绝暂缓/冲突，保留已选供明确取消，取消后禁重选；恢复或修复后可重新选择。M-batch-green 初次因既有最小夹具无可选 workspaceState 导致失败，按真实可选契约处理后 M-batch-green2 workbench 46 项 exit 0。M-batch-ui 首次观察器 JS 引号错误崩溃，宿主等待 done；经写入该隔离夹具明确失败结果使宿主正常退出，未杀进程，exit 1 保留。M-batch-ui2 正常私有桌面真实操作先选卡 1、打开、暂缓、返回问题模式：批接禁用、原勾选可清除、清除后禁重选，宿主/观察器/外层 exit 0；截图 ui-39a6529c00bd4b2b94e9af9c0087cda3.png 已看，Default/前台不变、桌面关闭。

第八批：补齐同一暂缓语义的单卡接收与未保存稿反馈：暂缓卡的接收按钮不可用并提示先打开恢复，宿主再次拒绝伪造或过期点击；有候选、原文或返修草稿时问题批接按钮禁用并注明先保存或暂存。M-deferred-unit 46 项 exit 0，M-deferred-ui 正常私有宿主 exit 0，实操未保存批注时批接禁用、暂缓卡单项及批接禁用且旧勾选可取消；截图 ui-866a3f1c58fc48ea824dbc14e2705827.png 已查看，Default/前台及隔离记录见 run-result。

最终影响链：M-translate-ui 使用合成供应商及最终源码，宿主、观察器和外层均 exit 0；问题与可见卡自动显示中文、隐藏卡不预翻译，手动收起后切换全文仍关闭。截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-d2d94f523cec4cafab1bcbfde40cfde8.png 已看；独立 profile/专属 pipe 和私有未切桌面，Default 输入桌面及前中后前台 HWND 25630512 一致，桌面关闭。未访问实网翻译、真实论文、默认管道、MCP或用户窗口；不构建、安装或发行。普通尺寸 UI 不替代母集中明确列出的未测项。

窄窗口尝试 M-access-ui 宿主 exit 0、观察器/外层 exit 1：调整外层 viewport 至 560 后，VS Code 审核 iframe 实际仍为 787，未达到测试前提；该结果是测试宿主尺寸限制，不能当作产品通过或缺陷。该次按钮可聚焦，未完成键盘路径；Default 输入桌面和前中后前台仍为 25630512，私有桌面关闭。原始日志保留，不存在截图或删除操作。

M-access2-ui 尝试在隔离宿主调整缩放后 iframe 仍为 787，观察器/外层 exit 1；仍未达到窄窗口测试前提，不当作产品缺陷或通过。

M-R1：总控 M-controller2 以真实 295px 审核 iframe 及截图 ui-bc8d895e3f804ac58ada62e88c1f5bee.png 复现问题卡三列过窄、批注文字逐字换行及保存按钮裁切；原外层无溢出断言不足以判断可用。修复仅将已有 600px 媒体查询内的问题方案布局改为单列，宽窗维持三列，不改变段落模式或批注协议。

M-r2-ui 正常 Development 独立 profile、专属 pipe、私有未切桌面：实际 iframe 295px，ABC 同列纵向排列，composer/文本框/用途/保存/取消边界及内容宽度可容纳；截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-60c3f581503944c99623370269414890.png 实看，英文和按钮可读。实际键盘从输入框 Tab 到保存并 Enter 后，M-r2-verify 读隔离项目真实状态 exit 0，卡 1、精确版本 270a51ea1ed096c2607921a56381e90cea722445992ad72b20cf29074faced7a、方案 A、candidate [0,9) 的 Paragraph 及用途 revision 均匹配；当前项仍为 3。同一宿主安全调整自有窗口后 iframe 1035px、ABC 恢复并列，截图 ui-2f9a91efcb11127eaeb90dae3c0d96a5.png 已看。宿主/观察器/外层 exit 0，Default 输入及前中后前台 HWND 25630512 一致，桌面关闭；M-r2-workbench 46 项 exit 0。复用总控 controller2 的键盘方向/Tab 及 host refresh 后草稿、精确范围、滚动保护结果，和此前未受影响链。

失败保留：M-r1-setup 内置准备已成功，随后误重复执行 M-r1-prepare exit 1，已存在隔离状态导致 begin 冲突，没有删除或覆盖；M-r1-ui 的合成键盘 Enter 缺少字符事件，等待保存超时 exit 1，host 无 feedback 写入；修正键盘事件后使用全新 r2。M-controller1 不支持的 Electron API、两次旧 access 尺寸前提失败均仍保留。所有 M-r1/M-r2 完整日志及隔离数据在 D:/latex-writing-checks/review-efficiency-20261122；不触真实论文、默认管道或用户窗口，不构建、安装、发行、重载或删除。

M4 交付：总控审核通过 M-R1 后按既有发布安装授权准备 0.9.63。起点 24e21bc630af51921506860a665866b1f56c9c39 与 origin/master 一致、clean；本地及远端 v0.9.63 tag 和输出目录未发现，Release API 明确 HTTP 404；闭包检查 M-delivery-closure exit 0。复用 M92/46、M-R1 46 与实际隔离 UI/总控组合覆盖，不重跑未受影响功能组。CLI 安装登记不代表活动宿主已加载；不重载用户窗口或 MCP、不访问真实论文、不删除。

M-delivery-mcp 和 M-delivery-publisher-test 隔离检查 exit 0；版本核对首个 M-delivery-version 因外置脚本缺项目 PYTHONPATH 报 ModuleNotFoundError exit 1，补显式路径后 M-delivery-version2 exit 0，package 和 MCP 都为 0.9.63，首败保留。完整记录在 D:/latex-writing-checks/review-efficiency-20261122/M-delivery-*。

0.9.63 唯一构建 M-delivery-build exit 0，构建输入 77cf48704e85f1e750443498ce596e1bc9b7f25b；dist/v0.9.63/texscholar-0.9.63.vsix SHA256 7153c48e18a40fc71ed2fc843f37e08138b69758d239cbdef580c104d3a83645，texscholar-0.9.63-source.zip 为 1da3fab8244c1ed14cc4346f6f6e08df37b6dfd7fe8222ae972b9153c41014f5，SHA256SUMS.txt 为 c7f4b0e28b649c66a30b6b5f7ea7cceccbe74800870b3a65ca5af6ed349c4d0c。附注 tag v0.9.63 对象 792c122b3d668d9da4b9bfb105239da72f04be92，目标为构建输入，附注列 SOURCE-COMMIT 和双包摘要；普通推送 exit 0，远端对象和目标一致。手动以未引用的 PowerShell `v0.9.63^{}` 查询时命令解析失败；随后以 git cat-file 与远端 ls-remote 分别核对成功，未变更 tag。

M-delivery-publish exit 0，正式 Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.63 非 draft、非 prerelease，API 三附件摘要与本地一致，M-delivery-verify exit 0。真实命令 `code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.63/texscholar-0.9.63.vsix` exit 0；CLI 及实际 manifest 显示 local-research.latex-writing-tools 0.9.63，登记 source=vsix、pinned=true。同包身份由摘要核对；未重载活动宿主，安装登记不表示当前窗口已生效。桌面 MCP 曾有 0.9.60 版本拒绝的旧观察，本轮未探测其当前状态或重启；实网翻译质量未测。未触真实论文、默认 pipe、用户窗口，无删除或 cleanup。

S 首批：真实 CPU 采样指出 questionRows 中同一审核源位置被反复全文扫描，具体证据见计划。合成 246 条记录、68 活跃项、147020 Unicode 字符、两个问题的 S-location-baseline 两次独立表计算分别 617.75/578.83ms。现按当前审核源快照复用每项及旧锚点对应的位置结果，源刷新或保存更新时清空；不同问题旧锚点仍独立比较。S-location-reuse 同规模第一次 327.01ms、同快照第二次 2.67ms；这只是位置表测量，不是批接端到端 5 秒验证。S-location-tests 位置与问题身份定向测试 exit 0，覆盖 Unicode、不同旧锚点和新源重算。原事务/真实论文仍未触。

用户新增要求：问题及段落模式不展示候选下 AI 取舍、详细理由、事实变化核对与修改范围等解释文字；保留原文对照、方案身份、作者批注和操作状态，不改变底层元数据或审核语义。此项随 S 实现和验证。

界面精简：两个模式均不再渲染上述解释，保留原文、候选、方案标识、批注和必要状态；README 相应更新。S-simplify-workbench 46 项及 syntax exit 0；S-simplify-ui 在正常隔离 Development 注入合成取舍/事实数据，核两模式不显示解释且操作入口存在，host/observer/外层 exit 0；截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-5ec3ccdf86754911bb2a088bcef80011.png 已查看。所有证据与隔离保护保存在 S-simplify-* 和 s-simplify 目录。

批量合并方向：实际 acceptBatch 已一次调用 decide-batch 和返回卡片，后端一次 persist；未改为逐项接收。当前先复用同一快照的位置工作，逐项版本、方案、CAS、宿主和恢复保护不变。

接收导航与事务反馈：当前问题仍有可审核项时保留，否则进入后续有可审核项的问题；无可达项时明确已保存及筛选、暂缓/冲突入口。批接已保存但刷新或后续导航失败时明确勿重复接收。保存返回 false 时保留错误并提示先核对编辑器与事务，不认定磁盘未变。S-transaction-tests2 对 workbench/host edit/transaction exit 0；隔离测试模拟目标字节已写入而编辑器保存返回 false，确认事务保留且报错；还核当前问题剩余/下一问题、已保存但刷新失败。该模拟不证明真实现场具体拒绝原因或其事务已恢复；现场仍由总控在合格宿主上按现有协议单独核对。

翻译片段共享：同一审核卡原文/方案未变时复用定位差异，前端一次渲染复用相同结果；原文或候选改变即重算，保留原选区和版本核对。S-translate-final-test、S-translate2-ui exit 0；合成翻译验证片段、跨卡中文批注和 429 可见，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-b541bb17d76b438494c3c90ed66521e4.png 已看，私有桌面、Default 前中后 HWND 66058 不变。网络耗时与实网质量未测，未改变服务排队或超时。

六项隔离测量：S-speed8 在 246 总记录/68 活跃项、合成长正文、两个编辑器组中，从点击到选择清除及当前问题剩余项可见为 633ms，六项状态均 accepted/A、事务已清；host/observer/外层 exit 0，截图 ui-a1b7610ddcf84cc0b18f1172232a4126.png 已看。专属 pipe/profile 和私有桌面均核实，Default 输入桌面不变，但前中后前台 HWND 不同，不能声称前台恒定或把此轮签成完整 UI 保护验收；无证据将其归因于隔离窗口。单组源码显示时 S-speed4 观察器 CDP 会话断开并提前结束隔离宿主，隔离事务保留，不能当作成功或真实现场根因；S-speed5 同类双组业务 669ms、前台亦变化。S-speed6 业务观察 515ms，但外层对空桌面枚举返回 false/last-error=0 断言失败；S-speed7 修正该夹具判定后业务 563ms、外层 0，前台仍变化。S-speed/2 准备夹具状态写入及计数器分别出错，S-speed3 观察器引号语法错误，全部首败保留，未对任何未知结果重放或清理。以上不替代受保护前台恒定条件下的最终复核，也不能说明真实事务已恢复。

S-speed9 以相同合成规模在最新修改下测得点击到完成显示 546ms；六项均 accepted、事务为空，host/observer/外层 exit 0，Default 输入桌面和前中后 HWND 132560 不变，GUI 在私有桌面且桌面关闭。截图 ui-7fa71f8142064cf981129ed6e7b8dc43.png 已查看。该结果不代表真实论文事务已恢复或网络翻译耗时。

保存失败补充保护：隔离宿主注入实际保存后返回 false，验证正文可能已写而事务仍保留；界面显示恢复提示，禁止当前及其他卡再次接收，保留选择供核对。S-savefail3-test 49 项及 S-savefail3-ui、S-savefail3-verify exit 0，前中后 HWND 132560 不变，截图 ui-467d7bcc5f554b39b55a727caafa4d96.png 已查看。S-savefail 首次外层因空桌面枚举夹具判定 exit 1；S-savefail2-test 首次实现过宽禁用其他卡而有一项失败，收窄事务标志后通过；两者原日志保留。此人工注入无法确定真实保存失败原因。另一次只读验证脚本路径猜错和一次 PowerShell 引号错误均 exit 1，随后只读状态成功，无文件被删除。

总控现场恢复更新：真实事务 f2d0537322d016a432837f39fe5174cc634aceefbf1952cd7aa3452a0bdf57df 已由总控通过合格宿主和既有 writer/版本/脏稿检查执行 recover exit 0；读回 transaction=null，其他状态与原状态去掉 transaction 后相等，正文、论文 Git index 和 HEAD 不变。证据见 D:/latex-writing-checks/question-mode-latency-20261124/controller-recover-once.py 和 recover1.*。原 doc.save false 具体原因仍未知；本执行者未触真实项目或管道。

S 返修1后端：按用户要求将一批待译内容用独立编号合并到所选服务请求，严格校验分段及每段 TeX 标识后才写成功结果；缺失、重复或错位均报错，纯公式保持本地，429 不暗重试或换源。原单项协议保留。S-r1-translate-test2 合成供应商与原协议测试 exit 0；README 删去已撤展示的句数范围承诺。客户端合批和隔离界面验证随下一批完成。

S 返修1客户端：当前可见问题、原文和方案通过同一批次请求，精确身份独立路由；同文同类型/方案成功结果复用。旧视图在途请求不阻挡新视图，迟到结果依身份与源版本丢弃，同一在途项不重复发出；未保存稿、收起、手动重试与现有服务选择仍受原约束。S-r1-workbench-test6（设置专用 LOCAL_LATEX_TEST_ROOT）、test7 和 S-r1-translate-test2 exit 0，含慢旧批次、新视图、精确批注、错误编号、公式串段和429。S-r1-ui4 正常私有 Development 实测合成问题、三个卡片原文与方案合并请求并分别显示，译文划词保存后只读状态核 item/version/A/原始范围及问题身份；host/observer/外层 exit 0，输入桌面 Default、前中后 HWND 197346 不变，私有桌面关闭，截图 C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-d34e45836e1840489315ec1b041b09c2.png 已看。该实验为让多卡同时进入可见区临时缩小私有页面，截图前恢复正常倍率；只用合成文字，实网供应商对编号的保留和翻译质量未测，损坏编号会明确报错。

原失败均保留：S-r1-workbench-test 首次 Node 路径引用错误未启动；test2 因测试使用 setImmediate 假定旧调度而未等请求开始，改为等待实际供应商启动后 test3/test4 通过；test5 未设置隔离测试根导致 hostFixture 报错，补设置后 test6 通过。S-r1-ui 首个夹具将“请”误认作含“中文”而超时；ui3 内容和保存观察通过但外层对空桌面枚举 last-error=0 判错，沿已核实夹具修正后 ui4 全部通过。相关 stdout/stderr/process 与独立夹具保留于 D:/latex-writing-checks/review-efficiency-20261122，无删除。

S4 交付：版本和 MCP 一致性、隔离 MCP 及发行工具检查通过；新增 uuid 使用 Python 标准库，原打包清单已含受影响运行文件。S-delivery-version、mcp2、publisher2 均 exit 0；首次 mcp/publisher 误复用已有 M 夹具目录而拒绝运行，改用全新 S 根后通过，原错误保留。一次 PowerShell CLI 列表路径引用错误未启动，后续显式引用 list-before exit 0 显示 0.9.63。

唯一构建 S-delivery-build exit 0，输入 ba62764f843c0fef91343c0a09ade8bb5ac20488。dist/v0.9.64/texscholar-0.9.64.vsix SHA256 db12dc9566f971b1a856b26a2f1edfb52ab71aed5ec1891846db1940ea1c0122；texscholar-0.9.64-source.zip b5950b4527993d2869cb7cb62ae47a8897f3584bc6e85ce19dd904594aa4bd52；SHA256SUMS.txt 3cc583bc27d6e56f4cd03bfd55b5d52286631b8c6e10cfbd3ed5fb18193e8681。远端附注 v0.9.64 对象 100e0cee71dfd9c20e679c2c8778bd162b833188，目标为构建输入，附注含 SOURCE-COMMIT 及双包摘要；普通推送 exit 0。

S-delivery-publish exit 0，正式 Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.64 非 draft、非 prerelease，API 三附件摘要与本地一致，S-delivery-verify exit 0。实际 `code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.64/texscholar-0.9.64.vsix` exit 0；CLI 与 manifest 显示 local-research.latex-writing-tools 0.9.64，登记 source=vsix、pinned=true。未重载用户窗口，安装不代表活动宿主已加载；未探测旧桌面 MCP。总控 Bing 合成三段实网接口兼容通过，其他供应商编号保留及实网质量未测。真实稿原事务已由总控恢复，原 doc.save false 原因仍未知；未新接收、未删除清理。日志见 D:/latex-writing-checks/review-efficiency-20261122/S-delivery-*。

T 定位：总控只读现场 exthost.log 发现 ep、eq 两个解析失败，与业务日志中接收后移除的旧当前项身份和顺序一致；业务日志无绝对时间，不声称逐毫秒关联。本机 VSCode 实现按 TreeItem.id 生成 handle，同 id 换对象本身不足以证明错误。T-accept-red 在正常隔离 Development 使用旧代码，门控旧项 reveal 入口，在门控期间对合成项目实际接收该项并刷新移除，释放后真实 VSCode 返回 `Cannot resolve tree item for element 1/[... ,1]`；宿主/观察器/外层 exit 0（错误由夹具记录），截图 ui-af182a7b991c4111aa192a8976008a03.png 已看，非真实论文。T-id-red2 按 id 模拟父子解析并在移除/session 变化时给同类红灯；T-id-red 首次缺少隔离 package.json 未运行到断言，保留原失败。

修复在 reveal 进行中合并延后树刷新，结束后应用最新记录；同一 session 的文件、审核项及批注对象保持稳定，切换 session 或文件不复用旧身份，旧 session 队列不再选中新项。快速切项仍合并为最新目标，真正 reveal 错误仍向原调用方报告；不加等待延时或重试。T-tests-final 执行 inline_review/workbench 测试 exit 0，涵盖 id 解析、同卡刷新、批注父子、快速切项、移除及 session 换代。T-accept-ui 修复版同一隔离条件下在 reveal 门控期间实际接收合成项1，释放后选中下一项2、事务完成；host/observer/外层 exit 0，输入 Default 前中后 HWND 264506 不变、GUI 在私有桌面且关闭，截图 ui-38b71429ea65438393205f667c3e4a41.png 已看。正常刷新交叠 T-ui-run 另行 exit 0，截图 ui-baca384a4c9d4f099ff1df99836d9f1d.png 已看。

保留边界：旧代码同 id 刷新或合成 session 切换的 T-real-red、red2 未重现真实拒绝；red4 在 getChildren 门控下模拟移除但未拒绝，red5 等待第二次 provider 调用未观察到该调用、未拒绝；这些不是通过修复的证据。T-red 初期按对象引用模拟过严，不单独作为真实故障证明。所有原日志、完整 argv、隔离资料与截图保留于 D:/latex-writing-checks/review-efficiency-20261122/T-*；未触真实论文、用户窗口或默认管道。

T3 交付：预核 v0.9.65 本地及远端 tag 不存在、Release API 404、输出目录不存在；版本/MCP一致性、专用隔离 host/pipe 的 MCP 检查、发行工具测试均 exit 0，受影响运行文件已在原打包清单，无新增依赖。日志为 D:/latex-writing-checks/review-efficiency-20261122/T-delivery-*。版本与总控支持计划同批提交并普通 push/fetch；唯一构建 T-delivery-build exit 0，输入 23690cc69572933be3967c9c74a61ea1d00ed615。

dist/v0.9.65/texscholar-0.9.65.vsix SHA256 38d307664fd84f0850c74a7b6e6b291ee5c267d8343889123f172e8347ea592c；texscholar-0.9.65-source.zip bad16c4379378cc4031ee3ab887611a7b73b3f598123fc4c7e6c6eb654174fe8；SHA256SUMS.txt b8ebe7e4be9a40f2d12f49c41ac8e15b2cfc476b8ef2764ce1d7742671eac79a。远端附注 tag v0.9.65 对象 fe3a854862e1ff2e5dea8418414668b2008f54db 指向构建输入，SOURCE-COMMIT 和双包摘要精确，普通推送 exit 0。

T-delivery-publish exit 0，正式 Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.65 非 draft、非 prerelease，API 三附件摘要与本地一致，T-delivery-verify exit 0。实际 `C:/Software/apps/Microsoft VS Code/bin/code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.65/texscholar-0.9.65.vsix` 于仓库目录执行 exit 0，无 force；CLI 与实际 manifest 为 local-research.latex-writing-tools 0.9.65，登记 source=vsix、pinned=true。未重载用户窗口，安装不代表活动宿主已加载；未探测默认管道/MCP、未操作真实论文或删除清理。原首败和 T2 总控补充错误传播检查保留。

U1 附件：根据用户要求只输出所选范围的批注正文、状态、版本和必要选区身份，移除全文、候选、背景、习惯、协议和不真实的 known_feedback 收据；给出精确按需读取入口且明确作者约定仍须遵守。U-attachment-tests 在独立合成根运行 inline_review 测试 exit 0，覆盖本项/所选/全部范围及版本校验；MCP 按需链和其他用户新增目标仍待后续功能批验证，未宣称整阶段完成。

### U1 按需读取（本批）
- MCP 默认不注入未决项、资料、习惯或协议；精确编号及显式文件读取保留，文件角色和返修协议分别按需读取。同步初始化指引，旧完整附件收据仍受原契约约束。
- 隔离测试 U-mcp-tests 首次 exit 1：原断言要求隐式全局规则；改为验证显式文件读取后 U-mcp-tests2 exit 0（12 项）。原日志保留于 D:/latex-writing-checks/review-efficiency-20261122/。

### U2 后台接收
- 通过已打开文档的 WorkspaceEdit 应用受版本约束的编辑并保存；事务、旧状态和迁移路径共用，保留资格、原文、脏缓冲及保存失败检查。
- U-host-tests1 exit 0；私有 Development U-host-ui-run2 exit 0，未打开源文件时单项及跨文件批量接收后审核标签始终活动，源文件没有出现为标签，两个文件内容已读回；Default 前中后前台一致。截图 ui-2da80ea9a7f44ccfaab62fe136eeeb79.png 已查看。
- U-host-ui-run 首次 exit 1：夹具未导出 acceptBatch，并非产品结论；保留原日志。U-host-ui-prepare 首次 sitecustomize 导入警告，prepare exit 0；第二次修正 PYTHONPATH 后 exit 0。

### U2b 底部问题目录
- 同一树随模式切换：按完整问题身份分组，未绑定单列，共享项在各关联问题中出现；点击在问题界面定位对应卡片，并核批次与版本。原段落文件树及明确深审入口保留。
- U-directory-tests4 exit 0（93 项）；私有 Development U-directory-ui-run5 exit 0，实际切换问题、同名不同文件问题、跨文件卡及刷新，未保存批注及 [0,9) 原目标版本不变，前台/Default 不变；截图 ui-fa5958b783c34c25ab482008d16677ac.png 已看。
- U-directory-ui-run、run2 exit 1 为 UI 夹具使用无效无障碍名称，run2 实见问题分组；改用树实际文本后 run3/4/5 exit 0。U-directory-tests2 exit 1 为夹具缺少第二文件源码，补充后 tests3/4 exit 0。原日志保留。
- 最终身份复核提示加入后，U-directory-tests5 及 U-directory-ui-run6 均 exit 0；截图 ui-f63d990bacb043a0b235cbe16d09bf9a.png 已看。

- U-handoff-ui-run 与 U-handoff-mcp 均 exit 0：隔离真实后端导出选中批注，按附件参数实调 MCP 窄读、原文及资料按需取回；截图 ui-e48aa7b6e8864eb1a2328a6ecac0919d.png 已看。
- U-host-ui-run4 暴露关联卡移除后刷新保持绝对滚动值但批注位置漂移；同步刷新时保留可见批注或卡片的相对位置。run5 因子像素差 0.0625 严格相等失败，run6 按小于一像素验证 exit 0；内容、身份、版本及选区不变，单项/跨文件接收后目录已刷新。截图 ui-645291a85dbf44ff815a9c4ab0978c19.png 已看，原日志均保留。
- 总控按新授权已普通推送真实仓库既有格式化提交 323f78c，远端已核相同；未触真实暂存或正文。后台重试及旧提示状态未核。

### U2c 自动备份范围
- 自动备份包含已跟踪修改、暂存及未忽略的新项目文件；已有本地提交经私有目标、祖先和历史隐私核验后普通推送。排除审核目录、临时写入和凭据，保留原互斥、恢复及失败可见机制。工作文件与暂存均变化时取已保存工作文件；仅暂存变化时记录暂存并保留工作文件。
- 隔离 bare 仓库 U-backup-tests5（7 项）与 U-backup-tests6（10 项）exit 0，覆盖本地领先、暂存、新文件、隐私/忽略、真实远端推进及分叉、离线续传、hook、并发和作者批注保护；未连接真实论文。
- U-backup-tests3 首次 10/11：旧测试在存在未决批注时错误期待新批次成功；现依现有 source_review 的保护契约断言拒绝，其余保护和覆盖保留。后续 tests5/6 均通过，原日志保留。

### U2d 方案框批选

问题模式可通过方案框非交互区域选择对应项、版本和方案；复选框可取消，键盘选择、目录选择、计数和高亮同步。拖选文字及操作控件不触发批选。

验证：U-choice-tests3 94/94，exit 0；独立 Development 的 U-choice-ui-run4 exit 0，覆盖 B/C 切换、共享项、目录更新、取消、键盘、拖选和编辑按钮，隔离源文件及状态字节不变，默认桌面与前台保持。截图 ui-1a0f65bc918c41788ea8f455eb7a63f8.png 已查看。U-choice-ui-run2 因观察脚本引号错误 exit 1，原日志保留；修正后 run3、run4 exit 0。

### U4 正式交付

预核 v0.9.66 本地及远端标签不存在、Release API 返回 404、输出目录不存在；专用隔离 host/pipe 的 MCP 检查及发行工具检查均 exit 0。版本与 MCP 核对 U-delivery-version 首次因未设置 PYTHONPATH 无法导入 exit 1，设置后 version2 exit 0；一次版本编辑命令引号错误未写入，后续修正。原失败保留。运行清单已含本轮受影响文件，无新增依赖。

版本与总控计划同批提交并普通 push/fetch；唯一构建 U-delivery-build exit 0，源码 d117c52ab97b5e7f3c4f9c4b0ce9d1f2973c10df。dist/v0.9.66/texscholar-0.9.66.vsix SHA256 2db62b1caa82e7a235f7d0000e0bfd30bb6c26838d4a95f5180c20375c9d5bef；texscholar-0.9.66-source.zip 98f23877e9f35c2713008163e36aa6465eca3952009698bebd2b2f6eb6fed02a；SHA256SUMS.txt bf3fd6849835316faf5d37193576334a3f535735b7e50750c276bd19fad956a2。附注 tag v0.9.66 对象 9731e11aeb9c187207d151df51aaf3881ca1f9ec 指向该源码，附注记录 SOURCE-COMMIT 和双包摘要，普通推送 exit 0。

U-delivery-publish exit 0，正式 Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.66 非 draft、非 prerelease，API 三附件摘要与本地一致，U-delivery-verify exit 0。实际 C:/Software/apps/Microsoft VS Code/bin/code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.66/texscholar-0.9.66.vsix 于仓库执行 exit 0，无 force；CLI、manifest 为 local-research.latex-writing-tools 0.9.66，登记 source=vsix、pinned=true。未重载用户窗口或 MCP，安装不证明活动宿主已加载；真实备份是否重试未核。未触真实论文或删除清理。完整命令及日志位于 D:/latex-writing-checks/review-efficiency-20261122/U-delivery-*。

### V1 精确批注交接

保存返回实际 request 身份与快照，保存并交接只发送该笔；失败重试不重复保存，核批次、版本和原快照。顶部及所选项入口先明确选择批注，支持跨项多选和显式全选，旧版、暂留和其他状态可选；未选批注保留。V-workbench-test7 exit 0，94 项；V-handoff4-run 正常私有 Development、专属 pipe，实际先保存同项三条旧意见，再保存并交接新意见，附件不含三条旧意见；选择跨项两条后附件只含所选，host/observer/外层均 0。截图 ui-fde2b66c777d4c07a7a64a31adfde73f.png 已看，Default 前中后前台不变；Codex 添加命令为隔离桩。V-handoff2-run exit 1，观察器遍历重建后的旧 DOM 导致第二项未选；逐次重取节点后 run3/4 exit 0。首次 V-workbench-red 未创建测试目录，其后 test2 夹具与旧契约不符、test3 重试桩缺 session，均保留原日志。

### V1b/V1c 任务提示与资料范围

助手日常任务保留明确目标、项目/版本、所选范围、连接与按需读取入口，不预读或注入整份论文资料、个人习惯或批注；显式机器配置任务仍保留其既有配置说明。V-writing-test 首次按旧行为期待自动规则收据而失败，修正测试为当前按需协议后 V-writing-test2 exit 0（含真实输入区准备入口和目标/选区），所有首败保留。

空个人资料和空论文要求本来允许保存；read_paper_background 新增 kinds / sources 精确筛选，筛选结果标为 partial 且不返回可用于写入的 revision，写前必须无筛选读取。V-mcp-tests3 独立宿主/专属 pipe 12 项 exit 0；隔离测试验证历史来源重分类后当前要求为空、旧文本/来源和候选意图摘要不变、作者以后明确添加的约束可读。历史注释应标明非当前要求，待审意图不自动升为约束。

总控只读事实：真实 profile 的 personal 为空，papers.entries 含 constraints 112、other 40，22 个候选 rule_source 均指向 other、constraints 无绑定；未由本执行者读写真实资料。供总控核准后协调的最小方向为在同一记录的精确 CAS 版本上，将已核对的历史 constraints 改为 other 并在 scope 明示历史原注释及原范围，保持 text/source/evidence，逐字保留其他条目及候选 proof；实际真实变更和新旧记录对照由总控独占，不在本阶段执行。当前旧记录未改，不能称真实论文要求已清空。

补验：V-handoff5-run exit 0，在同一隔离实例实际编辑旧批注并交接，附件只含改后的该条；截图 ui-60923ff98adf42978515fa943b8fc615.png 已看。V-workbench-test8 94 项 exit 0；选择失效时在批注选择对话框显示错误。V-writing-test4 exit 0，隔离本地资料库预置迁移资料和个人习惯哨兵，实际任务附件包含明确目标与选区、未注入哨兵；所有记录不触真实项目。

V-handoff6-run exit 1：隔离界面尝试先操作暂留时未观察到暂留完成，等待到期；不认定产品原因，原记录保留。新 V-handoff7-run 在隔离夹具预置暂留批注，实际跨项选择并交接后附件准确标注暂留，且新建和编辑各只发送对应单笔；host/observer/外层 exit 0，截图 ui-949fa9ba011348e29700acc60ab9ba12.png 已看。该轮不宣称暂留按钮操作已经验证。

V-handoff8-run 暂留及该条精确附件已实际成功，但观察器在上一操作结束前触发编辑后无限等待附件；为正常结束该隔离进程写入测试用占位附件，故最终 exit 1，不能算该轮通过。V-handoff9-run 等待实际忙态结束后覆盖暂留、选择、编辑和附件，host/observer/外层 exit 0，截图 ui-a89b85523103460aac81b239ca83de79.png 已看；V6 首败与 V8 人工占位均保留。

### V3 正式交付

预核 v0.9.67 本地及远端 tag 不存在、Release API 404、输出目录不存在；专用新隔离根和 host/pipe 的 MCP 及发行工具检查、版本一致性均 exit 0，本轮无新增依赖，运行清单覆盖受影响文件。版本与总控计划同批提交并普通 push/fetch，唯一构建 V-delivery-build exit 0，输入 5979037e47a702b97f0e56d0c60471db129f6f04。

dist/v0.9.67/texscholar-0.9.67.vsix SHA256 9310cb903c71262fd8fc40474daa3ef59fcd417d3fa3bf29b2b757fc4497d75b；texscholar-0.9.67-source.zip 998de3abcc53522d80315c590eabf3fc598fc0bd22bf9037ffef662ecf3d6f34；SHA256SUMS.txt 2db3493289b0c5b1f2cdbc8b4f85a51a401b12575b4edcf63878f9d062418e66。远端附注 tag v0.9.67 对象 d172400d26050deff94fffdb589f61f0b692da79 指向构建输入，附注含 SOURCE-COMMIT 和双包摘要，普通推送 exit 0。

V-delivery-publish exit 0，正式 Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.67 非 draft、非 prerelease，API 三附件摘要与本地一致，V-delivery-verify exit 0。实际 C:/Software/apps/Microsoft VS Code/bin/code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.67/texscholar-0.9.67.vsix 在仓库执行 exit 0，无 force；CLI 和 manifest 为 local-research.latex-writing-tools 0.9.67，登记 source=vsix、pinned=true。未重载用户窗口或 MCP，安装不代表活动宿主已加载；未外发真实论文或实测网络 AI。完整命令和日志见 D:/latex-writing-checks/review-efficiency-20261122/V-delivery-*。

真实 profile 资料由总控在此之前依用户许可独占重分类：revision 3→4，当前 constraints 和 personal 均为空；原文/来源、其余条目与22项候选 proof 及论文 state 不变。证据由总控保管，本执行者未读写真实资料。

### W 已完成批注生命周期

W-lifecycle-red 对接收后的旧版批注仍进入交接及决定后旧批注仍存储两例均 exit 1；W-lifecycle-test8 隔离 FakeHost、专属 pipe 的六项 exit 0，覆盖接收/拒绝、暂留及同身份镜像、旧数据预览和 CAS、未决项、检查点保护及事务中断。新增决定在同一事务状态中移除该项非暂留批注，暂留项保留；有正文事务时将原状态放在既有事务恢复对象中，直至安全检查点回收。旧数据使用 `review_checkpoint.py prune-completed` 预览，显式 apply 需原 writer lock、精确 state SHA 和无未决事务，不删除任何文件，不压缩未备份候选；实际论文未执行。接收并不代表科学问题已验证。

已完成项不进入目录、管理选择、CLI/MCP 或返修附件；待处理及暂留仍可按确切身份读取，取消暂留时若该项已完成则同时移除对应镜像。W-mcp-test2 三项、W-inline-test3 六项及 W-client-test1 exit 0；源码首批 e9cb593611db0080594731e5cccded40fe02e320 普通 push/fetch 一致。W-lifecycle-test3 因隔离夹具 counter 未更新 exit 1，test4 因夹具缺少命令参数 exit 1，修正夹具后通过，首败保留。

W-ui-run1 因未先准备隔离项目导致宿主无法打开文件而 exit 1；W-ui-run3 使用全新私有 Development 及独立 pipe，实际新增两条、暂留一条、接收、管理及交接，读回仅暂留批注且 transaction 空；宿主/观察器/外层 exit 0。Default 输入桌面和前中后前台 HWND 855702 不变，私有桌面已关闭；截图 `C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-faa735de9853409b80deab73e88ee31c.png` 已实看。该隔离项目无 Git 备份目标，不能据此声称实际备份成功。完整 argv、环境、原始输出及首败在 `D:/latex-writing-checks/review-efficiency-20261122/W-*` 和对应新隔离根。

物理对象未删除：现有 `compact` 继续以已核验的备份检查点和共享依赖为边界；真实旧记录清理及对象精确预览须由总控在合格宿主、状态和备份条件核对后协调。未触真实论文、资料、窗口、默认 pipe 或 MCP；未安装、构建或发行，未运行含删除的 cleanup 测试。

### W-R1 恢复与自动备份衔接

总控审核确认前述整份 `state-before` 不被任何恢复消费者使用；本次删除该复制及标志，前段“原状态放在既有事务恢复对象”的描述撤销。W-r1-lifecycle3 七项 exit 0，实际中断事务后核恢复对象不含完整 state，原正文冲突仍拒绝，恢复后完成批注退出 state、held 留存；远端版本、正文 blob、session 不符时不精简。

原自动备份只记录并推送源码，没有调用 `compact` 或 `cleanup`；只有作者成果收尾调用这两者，故不能称原自动备份已经释放候选。现在远端确认后读取已有保存凭据，校验 session、具体候选版本、源码 blob 及 HEAD/origin，再按待审依赖和 held 保护精简已接收候选引用及对应已用凭据；不删除对象文件，不改作者决定。备份成功但精简失败明确提示，随后无源码变化的备份重试先重新核远端再补做。无源码变更确认、失败重试及旧式状态保持原边界。

W-r1-backup7 在新隔离 bare 仓库实际验证：断网不精简；远端确认后模拟精简失败可见且待重试；重试仅移除有证明且无依赖的候选引用，held、共享依赖及 pending 保持；无引用对象可预览，磁盘文件均保留，exit 0。W-r1-backup-extra2 原旧式备份和无变化确认两项 exit 0。备份测试首轮因原测试未隔离需要复核的候选而不再触发旧断言 exit 1，测试隔离该受保护场景后通过；backup2 因恢复分支未回传精简 ID、backup4 因 anchor 仍引用旧对象各 exit 1，修正后 backup7 通过，首败保留。

自动精简只释放状态和后台凭据引用，不做物理删除；现有自动备份不调用 cleanup，作者成果收尾才依原受保护检查点机制处理对象。真实23条旧记录只由总控做过只读预览，尚未 apply；真实文件精确预览和清理仍由总控协调。本次未操作真实项目/窗口/默认 pipe/MCP、未删除文件或执行 cleanup apply。

### W4 正式交付

总控 W-R1 最终审核通过后，预核本地/远端 v0.9.68 tag 不存在、Release API 返回 404、输出目录不存在；原登记为 0.9.67。版本与 MCP 一致，独立 FakeHost/专属 pipe 的 MCP 和发行工具检查 W4-mcp、W4-publisher 均 exit 0；运行清单包含受影响模块，无新增依赖。W4-version 首次因独立脚本未加入 src 导入路径 exit 1，补齐后 W4-version2 exit 0；只读查询不存在的 `.vscodeignore` 及 PowerShell 展开 tag 后缀时各有错误，均未写业务数据，远端标签后由 W4-tag-remote 正确核验。

版本及总控 plan/index 同批普通 push/fetch，唯一构建 W4-build exit 0，实际输入 a8c59927a01bafd397d2b8436e09fca6569c1ade。`dist/v0.9.68/texscholar-0.9.68.vsix` SHA256 `98e568a125584c49e32c5ac5382546517403d4f2bb2134a4ae43bba50313424c`；`texscholar-0.9.68-source.zip` `2a29cff4a72c04e875047cb7018084f28a9c766e8c4ca49e4596011226de9e9b`；`SHA256SUMS.txt` `3654b35815b4c242bc38b39ac7501cebcae2c391619fa4bd4a81b2a7336b1534`。

远端附注 tag v0.9.68 对象 e0ed041f750ccd2561de1f61da3822479015f5f4 指向实际构建输入，附注精确含 SOURCE-COMMIT/VSIX-SHA256/SOURCE-SHA256。W4-publish exit 0，正式 Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.68 为非 draft、非 prerelease；W4-verify 核三个 API digest 与本地相同，exit 0。实际在仓库运行 `C:/Software/apps/Microsoft VS Code/bin/code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.68/texscholar-0.9.68.vsix` 无 force，exit 0；CLI、manifest 和登记均为 local-research.latex-writing-tools 0.9.68，source=vsix、pinned=true。完整 argv、cwd、环境和日志在 `D:/latex-writing-checks/review-efficiency-20261122/W4-*`。

总控已独占处理真实23条完成批注并核状态；其首次后置比较因 state SHA 必然变化 exit 1，后续只读验证通过，源/index/object 后置断言未执行，不能称已实测。407个无引用对象未删除。此次未触真实项目/用户窗口/默认 pipe/MCP，无重载重启或包后冒烟；安装登记不证明活动宿主已加载。

### X 固定块预览后继续

普通已授权写作、位置明确时，MCP `prepare_block` 描述和实际写作指南现要求先预览并核对边界，再用返回的 block_id 和未变化源码/状态版本继续，不逐块询问；位置有歧义时询问具体位置，建立标记不代表接收候选。README 同步说明。手动选区入口原有确认、旧格式迁移及 `reassociate_block` 修复确认均保留，后端写入和宿主安全协议未改。

X-checks2 在独立根与专属 pipe，先核 FakeHostSession，再运行真实 Server.call 预览及 apply 和两个固定块边界用例，三项 exit 0：预览不改源码或状态，缺 block_id、实际源码或状态变化、非法边界均拒绝，合法预览返回 ID 后无需额外确认参数即可应用；保留宏边界及问题容器边界检查。X-checks1 在补充真实源码/状态变化断言前 exit 0；完整 argv/cwd/选定环境/stdout/stderr/exit 位于 `D:/latex-writing-checks/review-efficiency-20261122/X-checks*`。首次只读尝试使用不存在的 multi-session 技能别名路径报错，随后读取目录中实际技能文件。未触真实项目、默认 pipe 或用户窗口；未运行 UI、性能、删除、构建或发行。

### X3 正式交付

总控最终审核通过，返修 0；预核 v0.9.69 本地/远端 tag 不存在、Release API 404、输出目录不存在，原登记为 0.9.68。版本/MCP 一致及发行工具检查、全新隔离 FakeHost/专属 pipe MCP 检查均 exit 0；既有运行清单包含本次实际变更的 MCP 和写作指南。总控审查时两次只读猜测不存在的 JS 路径报错，随后核对实际 `src/writing.js`。

版本及总控计划同批普通提交 push/fetch，唯一构建 X-delivery-build exit 0，输入 65f13c63a01c57ebae66bba5c73e7cdef2c35475。`dist/v0.9.69/texscholar-0.9.69.vsix` SHA256 `8c444ed989fe66052456b1dcc335bbb70f6297a6ffd1d1919f4243cb4e70aac5`；`texscholar-0.9.69-source.zip` `4392c50f7f6221b28098e102f6c56b596e4e157033e8ed45b7983f1a590eff17`；`SHA256SUMS.txt` `1dce2b71f15851658861cf8c82c8b9051013e623eec02b0d04cdeb77f519ba8e`。

远端附注 tag v0.9.69 对象 130bb46b3f535b142bd626976d8682fa060c0634 指向该输入，附注包含准确 SOURCE-COMMIT/VSIX-SHA256/SOURCE-SHA256。正式 Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.69 为非 draft、非 prerelease，X-delivery-verify 逐项核三个 API digest 与本地相同，exit 0。在仓库实际运行 `C:/Software/apps/Microsoft VS Code/bin/code.cmd --install-extension D:/GitRepo/texscholar/dist/v0.9.69/texscholar-0.9.69.vsix`，无 force，exit 0；CLI、manifest 和登记均为 local-research.latex-writing-tools 0.9.69，source=vsix、pinned=true。完整 argv/cwd/相关环境/stdout/stderr/exit 见 `D:/latex-writing-checks/review-efficiency-20261122/X-delivery-*`。

未触真实论文/资料/用户窗口/默认 pipe/MCP，未删除或执行包后冒烟，未重载/重启；安装登记不证明活动宿主已加载，未实测网络 AI 提示质量。

总控X3元数据最终核对通过：本地/远端附注tag对象及构建目标一致，controller-x-release-meta.py实际读Release API、三附件摘要与本地包一致，实际manifest/登记为0.9.69、source=vsix/pinned，exit0。原始API/stdout/stderr/结果保留于D:/latex-writing-checks/review-efficiency-20261122/controller-x-release*。X返修0，plan/index及本交付尾集中收尾，无在途；未新增功能测试或包后冒烟，现有MCP连接和目标窗口需用户自行重新连接/重载后启用新版说明。
