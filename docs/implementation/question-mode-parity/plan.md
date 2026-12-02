# 问题审核与段落审核能力对照及优化

## AT阶段：决定入口与跨文件流程承接检查

**状态：用户2026-12-02已批准五批十项全部实施，重点完整流程与真实界面验收；全部通过后按原流程发布安装，不重载或重启。** 开工基线`b313e92ed92a43466c74cbc6a3b79139238367b7`，HEAD==origin/master且clean；产品仍为0.9.87，检查产品基线`3ac6a0177e5012de845b181785ceee0543f59743`未变。总控local/01a232d7-8003-7a51-a519-c2c6b086a0e2，唯一执行者local/01a2332f-0d6d-7823-8659-241b256c7e84，实际模型/强度均match/continue。下表同根因变体合并，I3注释产生假空行与I4公式环境清单缺项是两个独立判断缺口；不扩兜底或异常处理。

### 已确认问题

| 编号 | 正常触发与实际结果 | 根因及修复终点 |
| --- | --- | --- |
| AT-I1 | 已有待审回复a，随后必要正文2待接收；作者明确拒绝a，实际MCP `reject_options`被“回复尚不可审核”拒绝。正文2接收后但a未适配、原问题文字发生变化两种状态也同样拒绝，状态/源码不变。客户端实际`buttons()`同时禁用接收和拒绝。 | `Review._decide`把回复写作/接收前置条件用于所有决定，客户端继承该限制。将接收/生成/返修资格与作者明确放弃候选分开，贯通MCP、源码命令和审核页。保留准确编号/版本、owner/session、并发及旧内嵌写回安全检查；拒绝不修改deferred现稿、不接收正文、不确认无需正文修改、不代表科学问题闭合。 |
| AT-I2 | 正文1接收→回复a→正文2接收→适配a→同块新正文3；作者把完整固定块从main.tex移到本轮已登记section.tex，显式重新关联成功，3定位正确并接收。回复仍被旧正文2阻断，实际返修拒绝“正文编号：2”；2仍指向main.tex，未与已接收3衔接。 | `reassociate_block`只更新待审项file，遗漏依赖判断使用的接受记录；后续接收仅在同一file维护继任关系。按已确认移动的块身份衔接当前有效位置、接受依据及精确继任关系，核readiness、现稿/目录/交接、PDF及备份消费者。不可按同块一律替代历史项，须保留实际范围、问题关联、原决定/版本/接受事实及备份历史。新正文接收后可按实际依据返修原a，回复仍待作者接收。 |
| AT-I3 | 同一自然段两句之间有独立作者注释行，TeX可正常编译，但实际`prepare_block(kind=paragraph)`拒绝“范围过大”。 | `validate_review_unit`删除注释文字后仍保留空字符串行，凭空造出段落分隔。按TeX注释的行语义判断实际段落，原注释及源码保持；真正空行/独立格式仍按原单元契约分开。涵盖准备块、提出、返修与人工编辑消费者。 |
| AT-I4 | 独立完整`alignat`、`flalign`公式经amsmath实际编译成功，实际`prepare_block(kind=display)`仍被当成过大范围；equation对照可通过校验。 | 完整环境的审核单元清单遗漏已有安全边界/PDF支持的显示公式环境。集中对齐实际已支持的完整公式单元，核块准备、候选及PDF；不允许正文和公式混包，不扩任意环境解释器。两个公式变体合计一项。 |
| AT-I5 | 合法`\input{"section name.tex"}`真实编译exit0且recorder包含该文件，角色structure却includes=[]、unresolved保留引号，PDF source_graph也只剩main.tex。子文件候选不能进入该主文档预览范围。 | 共用字面包含解析把文件名外层TeX引号当作文件名字符。按已支持的字面文件路径解析合法引号及空格，角色图与PDF范围统一；不猜动态宏路径，不改变项目边界校验。 |
| AT-I6 | 已有受插件管理、合法多行args数组的MCP配置，更新Python/launcher时抛TOML解析错误，原文件未写，连接更新无法完成。 | `mcp_config.configure`按单物理行替换args，留下旧数组后续行。按完整TOML值边界更新自有字段，保留其余服务、用户超时/审批/env及注释等既有契约；不覆盖未管理连接，不增另一份配置。 |
| AT-I7 | 首次导入时已有同名local-paper-pdf编译工具且命令不同，实际apply追加第二个同名工具，两个定义同时保留；配方按名称引用因此歧义。 | 初次merge只按整对象去重，未按工具/配方实际名称身份处理冲突。保留用户选择并明确报告同名冲突，或沿已有明确替换入口更新；普通导入不得生成重名工具/配方，已归属设置的正常更新保持。 |
| AT-I8 | 安装ChkTeX Python适配后，作者追加一个lint参数，再执行恢复配置。实际restore保留改过的Python参数，却把执行路径还原为chktex，最终为chktex搭配-X utf8及.py参数。 | path/args被作为无关设置分别恢复，破坏同一命令契约。将既有适配器路径与参数按实际依赖配对恢复；任一部分已被作者改动时保持可执行组合并说明保留项，不覆盖作者新参数，不加额外确认。 |
| AT-I9 | 合法章节命令在`\section`与标题组之间有注释/换行。实际read_context返回它为available_sections，但将该原始选择器原样回传仍section_selector_invalid。 | `heading_end`能读注释，`section_span`又用不支持注释的独立正则拒绝同一命令。复用完整命令解析，使返回的可选项能被实际读取；仍拒绝歧义、注释内/逐字内容中的假标题，不扩宏展开。 |
| AT-I10 | 页面从项目A切到B后，仍带A项目、owner及旧版本的排队finish消息进入实际createWorkbench接收链，实际调用services.finish(B)。尚未执行真实Git写入。 | finish分支位于现有身份校验之前，使用变化后的active。将该作者备份入口纳入原项目/页面/版本归属校验并固定本次目标，拒绝已失效消息；保留后续用途填写、作者备份确认及原Git保护，不把派到错误入口夸大为已发生误推送。 |

### 覆盖与证据限度

横向核对公开命令/激活顺序、首次任务/所选批注交接及MCP；角色/背景/个人提示；选区/稳定块/候选、批注用途/历史/适配；正文与共享回复的准备、决定、依赖和阶段导航；筛选/暂缓/草稿、问题定位/翻译消费者；正式/审核PDF与双向定位、保存监听、备份/精简、新批次和导出；另核引用/证据读取、格式/ChkTeX、配置及更新入口。按当前源码与必要调用链检查，不等于全部命令实机通过，不声称穷尽所有bug。

原证据`D:/latex-writing-checks/review-pdf-insertion-20261201/AT-audit1`：`backend.py`经实际Server.call拒绝入口复现I1三状态，经实际Review准备/接收/重新关联复现I2；`frontend.cjs`运行当前客户端按钮函数；`check-result.cjs`精确检查移动后blockers错误残留2；`rework-after-move.py`实际返修再证阻断。四次exit1均为红例，非修后通过。首个backend最终ready断言过宽，原脚本保留；后续精确断言只要求清除错误正文阻断，不要求自动令旧回复可接收。Python业务child均自身正向证明FakeHost、AT专属根及非默认私有endpoint。接口源码版本0.9.87，用户活动MCP未探测；本轮无真实UI、编译、备份或网络AI验收。

扩展证据`AT-audit2`：python-probes实际单元校验、角色/PDF图和隔离Codex配置更新；setup-probes实际apply/configureChktex/restore，仅内存VSCode设置；section-probe及section-exact走实际Server.message tools/call，后者从首次响应取原始CRLF选择器，仍返回错误；finish-probe走createWorkbench真实show/receive，备份service为捕获目标的本地桩。unit-compile以现有pdflatex真实编译注释段、两公式、带引号input和带注释章节，exit0且fls含带空格子文件；随后实际prepare_block三项均拒绝，state未变。六个外层runner均exit1，原argv/cwd/完整日志及JSON保留；setup-probes停在重复工具断言，恢复组合的错误状态已输出，第二条assert未运行。首次section-probe用了LF而文件为CRLF，保留该混杂结果，section-exact仅用接口原始选择器排除换行因素。所有Python业务child正向证明FakeHost、各自AT根和私有endpoint；没有真实UI、真实备份、网络AI或活动MCP探测。以上新增编译证据取代前段仅指AT-audit1“无编译”的阶段说明。

以下不列缺陷：旧candidate_panel界面没有生产调用者，当前仅复用selection；“关联改动”排除完结历史有既有明确契约/测试；正文接收结果变化后回复仍需适配是正确约束。未证明的第三方行为不计待修。

### 待审核的完整实施计划

以下五批已获批准，统一覆盖十项问题。Terra独占产品/测试/执行登记/Git及隔离测试/UI资源，连续完成五批及组合验收后一次冻结交包；总控保留plan/index，冻结测试期间不写共享材料。总控集中复审最终diff、必要消费者及原证据，仅对具体未覆盖断言补验，不重复有效小验收；明确最终通过后另派已获授权的发行安装。

- [ ] **AT1 决定与备份动作使用正确资格和归属**，解决I1/I10。集中修正后端回复决定、客户端按钮及备份消息目标。覆盖实际MCP、源码命令和审核页；必要正文待审、接受依据变化、问题失配、共享Q1/Q2、正常回复与独立正文；A→B切换时排队旧finish不得进入B，当前合法finish仍到原项目。核拒绝后现稿/其他项不变、问题仍待处理；原接收/返修阻断、准确版本/批次及旧内嵌写回约束保持。真实UI完成正文待审时拒绝旧回复与正确项目备份入口。
- [ ] **AT2 跨文件重新关联后能完成回复流程**，解决I2。修正重新关联与已接收定位/继任衔接，覆盖未精简版本及现有accepted_fact，保留真实历史。核main→chapter、待审与接受项共块、被替代链、多项同块不同选区、共享问题及同文件恢复标记；保留本轮范围、唯一标记、精确源版本和预览确认约束。走MCP/宿主重新关联→定位→接收新正文→上下文/readiness只列真实阻断→原a返修/作者接收→阶段更新→隔离备份精简/PDF承接。不能清空依赖、删除历史、自动作者例外或无条件忽略接受记录。
- [ ] **AT3 合法正文、公式与章节可进入写作流程**，解决I3/I4/I9。集中校正注释的段落语义、完整公式环境及章节选择器的解析一致性。实际MCP覆盖带作者注释的一段、多行候选/返修、完整alignat/flalign及原equation/align、返回章节选择器原样重试；LF/CRLF都应正确，真实多段/正文混公式仍拒绝。原注释保持，接口offset对应真实源码。用隔离真实TeX和页面验证公式候选、注释段及定位，不用删除注释绕过。
- [ ] **AT4 带引号字面子文件进入完整审核PDF**，解决I5。在共用包含解析处处理合法引号/空格路径，同步角色图与审核PDF；核普通input/include、嵌套字面包含、正文/回复各自编译入口及原注释/逐字排除。实际角色确认→子文件候选→主文档审核PDF编译并看见候选→正反向定位→接收后正式源码/PDF一致；未解析动态宏不猜测，原项目边界保持。
- [ ] **AT5 已有配置的更新、导入与恢复可用**，解决I6/I7/I8。隔离Codex home测试受管理多行args更新、保留其他服务/用户参数和未知归属拒绝；内存及专属UI配置测试同名工具/配方冲突、明确替换、重复导入、正常归属更新；测试ChkTeX适配完整恢复及作者只改参数/只改路径两种组合。真实UI通过专属profile完成导入/冲突提示/恢复，必要lint调用使用隔离虚构tex，所有配置均不指向用户全局文件。补齐mcp_config与setup现有相关测试，不能以覆盖作者设置或新添确认解决。

定向检查以`native_review_test.py`、`mcp_test.py`、`document_roles_test.py`、`review_pdf_test.py`、`inline_review.test.js`、`review_workbench.test.js`、`setup.test.js`及现有MCP配置/实际备份消费者的相关行为为范围，复用未改变的AS/AR证据；不整文件误跑性能用例。各批完成完整功能后集中检查与普通提交/push/fetch，支持docs随功能批同步。

统一真实界面验收在批准后进行：正常Development专属profile/pipe、私有未切换桌面、真实键鼠与逐图实看。组合链一“正文待审→页面拒绝旧回复→问题仍待处理”；链二“注释段/公式及带引号子文件候选→接收→同块返修→跨文件移动→显式重新关联→定位/接收→原回复返修/接收→隔离备份精简→审核PDF及源码定位”；链三“专属配置更新/导入冲突/恢复→连接/编译/lint消费者”。接口补验精确章节回传和旧项目finish消息，不把受控消息时序称为真实界面已复现。核界面、MCP和磁盘/state一致，未重新关联的移动仍阻断。AI为披露的本地确定夹具，Git为隔离bare，不声称实网AI或系统级URI验证。

不扩兜底、异常、性能或架构，不新增字段/路由枚举；不改全局SKILL、真实论文/候选/决定，不默认pipe、删除或清缓存。当前终点为五批十项及必要消费者完整验收通过，再按本轮明确授权完成原流程正式发行、同包安装与总控结案；实现交包前不版本/打包/发行安装，不重载或重启。

## AS阶段：后续正常流程完整性与顺序检查

**状态：AS1–AS6及AS-I7已完成，执行返修1；[0.9.87正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.87)并安装同一VSIX。** 最终功能冻结`104183f26bc9b33e85b6b69174e2dd76c214709b`，唯一构建源码`bad3444dd656ab40d55ea9b802108e2187e7ce9a`，交包HEAD==origin/master。用户2026-12-02“全做”及后续补充已批准本轮功能、提示与任务路由、完整流程和真实界面验收，不扩展兜底和异常处理。检查基线`0d2db07916e40659f8f19a781397594ae5cf2a63`，实施起点`3e0967a8aaf88516ecaeaef4b8113e639a1cc36f`，当时产品0.9.86。总控local/01a232d7-8003-7a51-a519-c2c6b086a0e2完成最终审核和交付核签；唯一Terra local/01a2332f-0d6d-7823-8659-241b256c7e84已交回全部租约、无在途。未重载或重启，活动宿主/MCP加载未知。

总控`controller-as-release-meta.py`独立核签exit0：本地/远端附注tag对象`a5a0c072420b8769a054fbed18be2682b2ede6d6`精确指向构建源码、SOURCE-COMMIT及双包摘要正确；正式API非draft/prerelease、恰三附件digest逐一匹配本地包与SHA256SUMS；实际manifest/extensions.json为0.9.87/source=vsix/pinned。发行必要版本/运行资源闭包、隔离MCP两项、发行工具十三项、唯一构建及同包无force安装均exit0；预期404真实exit1和Node DEP0169警告保留AS-delivery原记录。路由完整接口验收在仓库隔离MCP0.9.86完成，发行阶段隔离MCP0.9.87及四模块资格检查通过；不声称用户活动连接已更新，也未做包后冒烟。三docs集中结案同步，原红例、全部首败及未实测边界保留。

用户2026-12-02补充并直接授权AS5协作提示修正、AS6与当前安装写作SKILL一致的任务路由，均纳入本轮连续实施和同次最终审核、发行安装。原AS1–AS4及其完整流程和真实界面验收继续；新增范围仅涉及插件提示、上下文与交接和必要测试，不改全局SKILL、真实论文/候选/作者决定，不改变审核存储语义。组合验收确认的AS-I7（接收后PDF已成功但无活动项时状态不完成）已在原AS2完整流程范围内授权修正。

首轮冻结`56159def5efd17888e94f3d53bc92fdd5d36481d`集中审核退回R1：独占隔离红例`D:/latex-writing-checks/review-pdf-insertion-20261201/controller-as-role-link1`实际执行`document_roles.scan/save`及背景link，先关联后确认新位置新增子文件时旧角色被改、status变changed，真实exit1及隔离证明保留。R1角色确认仅写当前root的project_roles，保留旧paper_roles读取基准及revision/owner保护、共享背景身份；总控审两文件修正及原AS-R1-probe1（与原红例仅专属根/端点变化）和AS-R1-check1八项、check2实际MCP写入口日志，均exit0，两种顺序、两侧独立更新及旧共享登记均通过。AS5原人工样例混入内部审核过程，保留原文件及不通过事实；总控已人工评阅AS-R1-example/writing-example.md，正文/回复goal各自明确、共同事实与撤回要求正确，审核状态仅在元信息、审稿人文字不声称待审修改已完成，单次样例通过，不推断模型普遍写作质量。

最终审核复用AS1–AS6及AS-I7实际接口/消息链、CRLF映射、角色/背景与配置定向检查，核AS-ui5/12/18/26/29/30/32的真实退出、私有桌面/Default隔离及关键截图，未重复有效场景。AI为本地确定夹具，背景角色先登记后实际核对，Workshop配置声明及桌面归属为披露的本地桩；系统URI使用私有pipe路由，不称完整Workshop/系统分发或实网AI实测。AS6实际stdio初始化、不带modules上下文、四模块/receipt、首次任务及所选批注附件与三组隔离差异已核；测试源码版本0.9.86，用户活动MCP未探测，同版本数字不证明含新源码。首败及焦点变化等失败均留execution，不改签。原实现与R1未引入无依据防御、字段或第二份审核状态。通过后唯一必要版本/打包/发行/安装另派执行，仍无包后冒烟、重载或重启。

### 确认问题与受影响入口

| 编号 | 正常触发与实际结果 | 根因及修复终点 |
| --- | --- | --- |
| AS-I1 | Q1/Q2共享回复已有待审a，两个问题又各有必要正文。接收Q1正文后，Q2正文仍待审，单项和批量的自动推进均打开仍被Q2阻断的a。后端仍阻止接收，未发生越权接收。 | `review_workbench.advanceAfter`及批量接收的本问题分支直接选择回复，遗漏其他入口已有的完整readiness条件。统一本问题、下一问题、阶段页的推进含义；正文前置未满足时停在对应阶段并提供正文返修路径，不把自动跳转误作可审核。手动查看旧回复与接收资格仍分开。 |
| AS-I2 | 上述两个新正文全部接收后，原待审a需要按新正文适配；实际阶段是“回复审核中”、needs_review=true、回复ready=false且无正文blockers。阶段页隐藏准备按钮，点击“打开待审候选”又拒绝打开，无法从该页继续原回复返修。 | 阶段动作只覆盖正文阻断、首次撰写和已接收回复更新，遗漏“仍待审但需重新适配”的状态。补齐现有回复的查看/按原编号返修入口，与助手已有review动作衔接；不能当作首次生成或另建编号，不能解除接收限制。 |
| AS-I3 | CRLF正文中提交多行LF候选并按请求after提供精确fulfillment范围；同一请求在LF文件成功，在CRLF文件被拒“Range must match the complete selected option”，状态与正文保留。 | `source_review.propose`先把after改成CRLF，再用请求的原偏移验证映射。先按请求文字验证，并将文字和对应坐标一起转换为保存格式；读取、inspect/MCP与页面定位使用同一保存坐标。保留真实失配拒绝，不靠放宽quote校验。 |
| AS-I4 | 桌面端MCP版本失配，实际通知仅提供“查看桌面端重启步骤／重新检查”；AI助手生成的附件却要求点击“保存文件并重载VS Code”，该按钮不存在，且无法刷新桌面端连接。 | `startPaperTask`遗漏`runtime.desktop`分支，未复用已有归属信息和正确指引。通知、助手附件及关联配置提示按实际连接归属保持一致；只给正确人工步骤，不自动重载、重启或切换CLI。 |
| AS-I5 | 扩展已在无TeX项目激活后，新建首个TeX文件或加入论文文件夹；自动导入不运行，仍只有初次扫描。相同隔离状态下显式setup可正常应用预设。 | `setup.activate`只接启动和扩展变化，没有接已支持的项目变化。将首个真实TeX文件、论文目录加入及配置方案切换接到现有串行autoSetup；full/latex-only/off、用户已有选择、排除生成目录和不触发代码/Typst项目的约定保持，不新增轮询或新配置系统。 |
| AS-I6 | 移动/更换工作区后先确认文件角色，再选“关联已有论文背景”；新项目背景revision=0且entries=[]，仍被拒“当前论文已有背景；未覆盖”。 | 角色保存先创建空背景alias，UI按背景版本提供关联，而`paper_background.link`按alias存在一律拒绝。衔接角色登记与显式背景关联，保留当前已确认角色及所选原背景；角色关系需要核对时按现有确认流程处理，不以跳过角色确认、覆盖非空背景或自动认定两篇论文相同解决。补齐UI可选条件、实际link和MCP读取的一致结果。 |

### 检查范围与证据限度

已横向核对：公开命令/菜单/助手任务与MCP读取和写入接口；文件角色和背景身份；定向选区、引用/证据读取；固定块及候选/批注/适配；正文先回复、共享问题、单项/批量决定与阶段导航；筛选、暂缓、草稿恢复、中文译文；正式/审核PDF的主子文件、接收精简后的事实、请求队列与定位消费者；保存监听、备份/精简、新批次和导出承接。结合当前源码及仍适用的AR有效证据排查，未重跑AR整组或发行。没有把每个文件逐行审查、全部平台实机或所有可能bug穷尽写成完成。

以下检查线索不列为缺陷：恢复共同意见后客户端会重新报告dirty；完整文件和局部读取的全局注释差异有现行迁移及专用资料读取契约；各文档PDF输出位于各自主文档父目录，不会仅因同stem在不同目录就冲突；已精简关联记录指引Git查看是现有明确行为。未证明的问题不作为本轮必须修改项。

外部原证据根`D:/latex-writing-checks/review-pdf-insertion-20261201/AS-audit1`：

- `frontend.cjs`实际createWorkbench消息链确认I1单项/批量及I4助手附件与通知矛盾，`frontend-result.json`，exit1为发现缺口。
- `backend.py`执行实际固定块、候选、批注、fulfillment写入，LF成功/CRLF拒绝且原状态不变，`backend-result.json`，exit1。
- `backend-flow.py`实际完成原正文接收→共享a→两项新正文→逐项接收，保存`shared-before.json`、`shared-blocked.json`、`shared-stale.json`和`backend-flow-result.json`，修正命令后exit0；这是场景生成与观察，非修后通过。
- `frontend-phase-setup.cjs`消费上述真实cards，经实际questionRows/createWorkbench和阶段draw确认I2无出口；实际setup.activate的内存VSCode配置验证I5缺少事件订阅，自动写入0、显式setup写入93（仅mock内存），`frontend-phase-setup-result.json`，exit1。
- `backend-background.py`实际document_roles.scan/save与背景read/link确认I6，角色confirmed、空背景revision0但关联拒绝、源码不变，`backend-background-result.json`，exit1。

各runner的argv/cwd/stdout/stderr/真实退出保留同名前缀run.json与日志。`backend-flow`首次PowerShell参数组合错误使Python找不到脚本，exit2，原日志保留；第二次用明确完整路径后正常运行，未改签。只读检索中不存在测试文件/Windows通配路径错误保留工具输出，不是产品缺陷。所有实际Python业务child自身正向证明FakeHostSession、AS专属根和私有非默认endpoint；不接真实宿主。前端为消息链/VM/内存配置复现，未启动真实UI、实网AI、TeX编译、Git备份或MCP服务，不冒称端到端验收已通过。

### 已批准实施与验收计划

原四个用户功能批次加用户补充的AS5/AS6，以下功能及R1均已最终通过并完成发行安装；各批实际结果见execution：

- [x] AS1 回复审核与返修流程，解决I1/I2。统一本问题/下一问题、单项/批量、完整页/阶段页/底部问题目录及助手的当前状态承接：前置未满足→准备必要正文；已有待审回复需适配→按原编号返修；回复就绪→正常审核。集中验证共享Q1/Q2及单问题、筛选/暂缓、较新显式导航、旧回复和作者决定保留；不能只修一个选择器留下消费者分叉。
- [x] AS2 多行候选的精确批注适配，解决I3。修正换行转换和映射的顺序，覆盖LF/CRLF、映射位于换行后或跨行、中文/非BMP字符、多方案以及同源原文；MCP请求→保存→inspect/read_context→页面状态及定位一致。真实错误范围仍拒绝，旧批注身份/文本/用途/暂留/历史与正式正文保持，接收只能由作者明确执行。
  AS-I7补齐该批组合终点：最后一项接收、真实隔离bare备份精简、已有审核PDF实际成功后，即使shown_ids为空也更新同接收项/同文档状态；复用既有世代/session/导航归属，不让被取代任务、新批次或其他文档覆盖，不增加重试或回退。修后AS-I7-check1及AS-ui12有效，原ui8/9结果保留。
- [x] AS3 工作区移动后的论文资料衔接，解决I6。明确空背景登记与现有角色记录的关联规则并补齐UI与后端，不新增另一套论文身份。集中覆盖先角色后关联、先关联后确认角色、已有同背景关联、非空目标和真实角色冲突的既有保护；MCP按新位置读到明确选择的同一背景，角色可用、原项目资料不被意外重写。该批涉及共享资料身份，完成后再核正常角色确认/论文助手消费者。
- [x] AS4 自动配置和MCP指引，解决I4/I5。将真实项目事件及profile变化接入现有配置流程；按实际连接归属生成通知与任务附件。验证空项目→首个TeX、添加/移除论文目录、full/latex-only/off切换、用户冲突设置和生成目录排除；桌面端/VSCode端/未知版本及正常匹配的提示一致，配置检查与助手可继续，不自动操作用户重载或重启。
- [x] AS5 下发写作模型的协作提示。修正`src/writing-guide.md`回复信段：依赖待审正文的回复在审核记录中仍为草稿；面向审稿人的文字说明有依据的实质内容和位置；只有实际完成的修改可称已完成，保留页码/章节定位及作者接收语义。修正`src/collaboration-guide.md`已有intent说明：返修按当前位置提炼goal（该段或回复回答的问题）和preserve（当前仍有效的作者决定、必要事实、证据边界）；不复制被取代的措辞及历轮操作经过，正文和回复共享事实但各写自身任务。保留批注、版本、依赖和历史存储，不新增必填字段、字数硬限、关键词拦截或自动语义评分。按`mcp_server.rule_packet`及既有Server入口验证实际`get_instructions`请求response、`read_context`显式请求response都下发新提示；core自动携带intent指导，复用既有模块/receipt契约和双指南打包路径。用无关虚构小例子（一条意见关联待审正文和回复，作者撤回旧要求），实际读取返回提示后由唯一执行模型写出两份用途不同的候选/intent及审核草稿状态，总控人工评阅共同事实、不同任务、最新决定、待审与已完成措辞。接口验证和单次写作行为样例分别记录结论，不用固定夹具或关键词测试冒称模型行为验证，不触真实论文或候选，不新增AI代理或实网AI。
- [x] AS6 插件与已安装sci-paper-writing统一任务路由。初始化说明、不传modules的read_context、core/writing/response/feedback及首次任务和所选批注附件均按实际下发路径核对；最短入口可发现本地已安装SKILL，modules/receipt仅代表插件协议，未安装仍按原协议工作，不复制SKILL路由表或硬编码路径。复用作者要求、批注purpose、确认角色、精确位置/版本、原问题和依赖区分正文润色/审稿返修、回复/正文授权、讨论/诊断/决定/继续；只在缺信息会改变下一步时指向现有只读入口。回复实际保存边界和recovery不变，sidecar/旧owner保持。真实隔离接口验证三组差异：同一正文选区普通与审稿返修；同一回复阻断与可返修；同一批注先讨论与请返修。分别报告仓库HEAD/数字版本、实测MCP源码/版本、经过入口及结果，当前用户活动连接未探测，不把同为0.9.86或空CODEX_HOME称为已加载新版或无全局SKILL机器实测。接口上下文与模型最终写作质量分开判断，不新增必填字段、路由枚举、评分、关键词拦截或确认流程。

每批连续完成实现及受影响调用方后集中必要自动检查、diff审查和一次普通commit/push/fetch。沿原总控+唯一Terra角色连续实施，执行者完成全部小验收、真实界面及完整流程后一次冻结交包，总控集中审最终diff/必要消费者与证据，仅补独占缺口，不重复有效检查。规定检查只覆盖本次修改及受影响消费者，复用未变有效证据；不新增性能、超时/重试、回退、兼容包装或无依据限制，不删除/退役已有检查。

最终组合验收用隔离样例与正常Development专属profile/pipe、私有未切桌面和真实鼠标/键盘：①共享回复→逐项/批量正文接收→阻断阶段→全部正文就绪→原回复返修→作者接收；②CRLF多行返修经MCP保存→页面适配定位→作者接收→真实隔离bare备份/精简及已有PDF更新；③移动位置/确认角色→明确关联背景→助手按新位置读取并准备任务；④首个TeX/加入目录/切换profile→配置状态→MCP失配指引与生成附件。页面可操作性、实际源码/state/资料及必要PDF输出共同核对，不用文案或mock代替真实界面终点。AI可用明确披露的本地确定夹具；未测的系统URI分发、实网AI和其他平台不冒称通过。沿用silent-ui-screenshot前台保护、截图实看及真实host/observer/outer退出记录，不删除截图。

此前只读阶段已完成，现进入获批实施。最终审核明确通过前不构建、发行或安装；通过后另派原流程必要交付，复用同一包，不做包后冒烟。真实论文及正文/回复/state/批注/候选/决定/依赖和宿主登记继续只读；无默认pipe/MCP探测、用户窗口/Default操作、全局配置/SKILL/TeX写入、任何文件/目录/对象删除、缓存清理、重载或重启。

## AR阶段：全流程功能与接线检查计划

**状态：AR已完成，执行返修0；[0.9.86正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.86)并安装同一VSIX。** 五批统一最终审核冻结`02400a5e2ddd25c8c655ef102c206082d9b00220`，依次为`deb9c8b`、`133f5c6`、`b6cd81d`、`17875a1`、`02400a5`。唯一构建源码`86785ebfa297ab6084e5d396e7cb8b2d65a92cfc`，远端附注tag对象`aac29ac72096f9bea60ee93da3221b1705ff17bc`指向该源码，注释SOURCE-COMMIT及双包摘要正确；总控controller-ar-release-meta.py实核正式API恰三附件digest逐一匹配本地包、SHA256SUMS及实际manifest/extensions.json的0.9.86/source=vsix/pinned登记，exit0。必要版本/MCP两项/发行工具十三项、唯一构建及同包无force安装均exit0，预期404和Node DEP0169警告保留。三docs集中同步结案；真实论文/state未改，未重载/重启，活动宿主加载未知。用户2026-12-02批准五批、完整流程和真实界面验收及通过后原流程发行安装，不扩兜底或异常处理；原基线`f36c86003b56b311d577dbb2dcffcf376261e8e9`、0.9.85，普通Windows原仓及Git规则保持。

总控集中审14文件最终diff和必要消费者，核AR1-check1、AR2-check3、AR3-check1/2、AR4-check4/6、AR5-check5/backup1/node5/shared1/mcp1原命令/日志及真实exit0。共享回复继任正文按旧正文实际关联问题判断的整链返修属本轮前置顺序修复，不扩异常处理。核ui18/21/22/23/24/26/31的host/observer/outer均0、Default前中后HWND2885966一致、私有宿主不在Default且自有窗已退出；抽看共享回复v2接收后阶段、A项目阶段和import子文件PDF实际画布。UI所用inline_review与冻结源码只差自动更新失败catch的session保护一行，成功路径可复用，最后修改后AR5-node5已通过；ui18早于共享回复后端继任修复，其单A路径不受影响，后续ui22/31已用最终后端。真实Python child的FakeHost/AR专属根/私有端点核对及原失败保留，不重复有效测试/UI或新增性能。AI生成/附件为本地确定夹具、系统外部URI分发以私有pipe路由替代，不称实网AI或系统级URI测试；ui31空画布截图不签内容通过，渲染及ui21有效证据复用。全部租约已交回、无在途，现另派一次必要发行；真实论文/state不改、不重载重启。

现任总控为local/01a232d7-8003-7a51-a519-c2c6b086a0e2；唯一Terra现为local/01a2332f-0d6d-7823-8659-241b256c7e84，原执行local/01a22f9c-226b-7691-9b11-803ad714e3c8于caveman真实触发后完整同角色接替并归档。执行角色gpt-6.1-terra/high、match/continue，priority仅记录；没有新增审查或执行角色。总控独占plan/index及最终审核，Terra连续完成五批、小验收及另派交付；全部租约已交回、无在途。测试冻结不并行写测，支持docs随完整功能批同步，结案三docs集中提交。

### 检查范围与结论边界

已从67项公开命令清单与激活顺序，横向跟踪配置/文件角色、保存与编译、问题及稳定块、MCP读取与提出/返修、候选审核与批注交接、问题阶段与助手、依赖新鲜度、审核/正式PDF与定位、后台备份/精简/导出、新批次及多项目入口。重点核同一状态的后端生产者、宿主、工作台及客户端消费者，而非只看单个按钮。上述是源码与必要隔离消息链覆盖，不等于67项全部实机测试通过；配置、更新、编译工具等未因静态检查新增假定缺陷。

归并确认8项可达缺口，具体触发、影响和修复终点如下。未确认的动态TeX展开、外部扩展版本组合及真实服务行为不列为已证缺陷，也不承诺本次穷尽所有可能问题。

| 编号 | 已确认行为与触发 | 改进终点与受影响环节 |
| --- | --- | --- |
| AR-I1 | 显式排名候选只有A且附合法少方案理由时，源码快捷接收不传`--option`，后端要求显式A/B/C而拒绝。多方案和旧单候选是不同契约。 | 源码快捷键及其调用方正确携带唯一显式方案；多方案仍让作者选择，旧单候选兼容原契约。核单项、页面和批量决定，不能以默认猜选掩盖缺参。 |
| AR-I2 | 问题原文已失配，普通完整审核页仍显示“无需正文修改”；后端拒绝按旧问题确认。AQ已修阶段页和底部目录，普通页消费者仍遗漏。 | 三种展示均明确关联待核对并隐藏无效例外动作；正文已拒绝、问题身份有效时的作者例外保持。保留现有版本与问题身份检查。 |
| AR-I3 | A审核页保持打开、编辑器切到B后，“打开/刷新论文评论列表”把records及问题目录切到B而工作台仍为A，同编号可拼出A卡片/B目录；A页顶部“批注→Codex”也会重新discover到B。后台备份重试使用全局activeScope，同属归属接线问题。 | 评论列表、工作台、目录、草稿、监听及页面动作使用一致项目/owner/session；显式切换完成后全部切换，取消则保留原项目。页面批注交接和重试携带页面所属范围；命令面板入口继续按既有项目选择。未证明已发生错误正文写入，不将展示/上下文混用夸大为写坏源码。 |
| AR-I4 | A→B正文依赖中A返修后，B已标`needs-recheck`，工作台内容包/普通目录未完整传递或呈现该状态；B仍能由作者接收，依赖复核信息不可见。 | 将既有需复核状态及关联原因贯通卡片、目录、问题展示和必要交接。作者接收与依赖核对继续独立，不新增“一律禁止正文接收”的规则，也不把接收当解除需复核；按现有返修与重新核对路径解除。 |
| AR-I5 | 一个回复同时关联Q1/Q2，Q1正文已就绪、Q2新增正文3待接收时，回复完整readiness为false，但Q1阶段仍为“回复审核中”且readiness=true；助手据此生成返修回复任务，只选1/a，未先引导阻断正文3。后端仍正确阻止返修。 | 区分当前问题自身进度与所选共享回复的完整前置条件；准备、返修、打开/审核该回复时使用其全部精确关联问题及依赖，显示Q2/3并先处理正文。保留当前问题选择，不自动代收或跳到无关问题；已有有效/已拒绝/需更新回复共同回归。 |
| AR-I6 | 角色识别支持字面量`\import`、`\subimport`及无大括号`\input`，审核PDF的source_graph只识别部分带括号包含语法，同一子文件在角色图中存在、在PDF候选范围图中缺失。可造成子文件候选无可预览或被漏注入。 | 复用现有结构解析语义，正文及回复PDF按一致的已支持字面量包含图收集候选；覆盖嵌套相对路径及注释/逐字环境。随后以真实隔离TeX编译和可见候选证明，不新增任意宏展开解释器。当前只证解析范围不一致，尚未实编此变体。 |
| AR-I7 | 接收后PDF更新排队期间，备份先完成精简，所选已接收项仅剩accepted_fact/checkpoint、versions为空；inspect返回archived，PDF渲染仍索引`source_match`，实际KeyError，后续完整候选字段亦已不适用。 | 接收后更新以当前保存源码及仍待审候选生成完整PDF，正确承接已精简的接受事实；不复活旧候选、不暂停备份、不把历史候选存在当更新前提。保留当前源码/候选快照和发布一致性检查。 |
| AR-I8 | PDF关联持久化键仅repo/id。新批次复用1/a后只清内存关联，接收新项仍可读取旧持久关联，向旧主文档发起自动更新；新项属于paper.tex，实测请求为old-main.tex。 | PDF关联、自动更新及相关定位消费者使用既有项目/owner/批次/文档身份，批次变更后不将旧1/a关联继承给新项；原PDF文件及显式打开已有PDF能力保留，不通过删除文件处理。 |

核心定位：`src/inline_review.js`的accept、enableReview/renderRefresh、services、responseAction、queueAcceptedPDF及持久PDF关联；`src/review_workbench.js`的packet/directory/sync和页面动作；`src/review_workbench_client.js`的renderQuestionStage与卡片/目录展示；`src/source_review.py`的decide、stale、cards/question_stages及readiness；`src/document_roles.py`的structure；`src/review_pdf.py`的source_graph与_render；必要MCP、备份精简和定位消费者同步核对。

### 五个完整功能批次

五批已获批准。各批连续完成实现及必要消费者后集中验证，不按helper拆分提交；共享文件依次修改。顺序AR1→AR2→AR3→AR4→AR5，最后统一串联审核，不在批间重复全套/UI/构建。若后续发现新根因，先更新本节范围，不用零散小修替代完整批。

- [x] **AR1 决定入口与审核状态一致**，覆盖I1/I2/I4。补齐唯一显式选项参数、普通页问题失配消费者及正文依赖复核信息。验收唯一A/多A-B-C/旧单候选的页面与源码决定、合法作者例外/问题失配两种分支、A→B→C返修/显示/重新核对和独立项。保留“接收不等于依赖核对或科学闭合”。
- [x] **AR2 项目切换与页面动作归属**，覆盖I3。完成评论列表、工作台及目录状态切换，并让页面交接与备份重试使用准确范围。验收A/B均有1/a、当前页A而编辑器B、列表切换/取消、未保存草稿、关闭重开、项目移除；核页面内容、批注附件read_context.project及备份目标，而非只核标题。保留已有显式项目选择入口。
- [x] **AR3 共享回复的前置顺序**，覆盖I5。贯通共享回复的完整readiness、阶段展示、助手任务及必要MCP上下文。验收Q1就绪/Q2正文待审→先处理Q2正文3→共享回复准备或返修→明确选择/接收→两个问题状态一致，另核已拒绝旧回复、有效旧回复及正文再变后的更新。后端原阻断继续有效，不通过放宽后端来迁就前端。
- [x] **AR4 包含文件的完整审核PDF**，覆盖I6。统一角色识别与候选注入范围，保留正文/回复角色边界及现有正式PDF语义。用现有TeX环境可支持的import/subimport、无括号input、嵌套子文件和主文件混合候选进行隔离真实编译，实看原文/候选、方案及源码/PDF定位；同时核普通input/include/subfile、注释和逐字内容，正式PDF采用当前保存源码。
- [x] **AR5 备份精简与批次后的PDF生命周期**，覆盖I7/I8。完成接收后更新对精简记录的承接、批次归属及必要定位消费者。受控安排“前一PDF占队→接收→隔离备份精简→更新”顺序，确认精简前后均能更新正确文档、保留未接收候选；再新建批次复用1/a并切换文档，核旧关联不继承、手动更新及重开/定位仍可用。采用事件控制的正确性用例，不增加性能阈值、轮询上限或超时策略。

### 统一端到端验收与完成条件

Terra负责各批局部接口/消费者小验收及下表真实组合流程，基于现有source_review/review_pdf后端和inline_review/workbench/client宿主套件增加必要行为断言，具体命令及选择项写execution；不整文件误跑性能或未授权清理。复用未受影响的AQ及既有有效证据，不把源码检查称为UI验收。正常Development界面验证遵循silent-ui-screenshot：专属profile/pipe、CreateDesktopW私有未切桌面、真实鼠标/键盘、截图实看和磁盘/state核对，记录Default前中后前台、宿主不在Default及host/observer/outer真实退出。AI任务附件与生成文字可用明确披露的本地桩，不能冒称真实AI通过。只需组合覆盖各真实入口，不要求每个参数排列重新实点整条链。

| 串联场景 | 可观察完成条件 |
| --- | --- |
| 单A正文审核→上游返修→依赖项审核 | 唯一方案准确接收保存，需复核可见，作者决定与依赖标记分别保留和按原路径更新；多方案不误收。 |
| Q1/Q2共享回复→另一问题新增正文→重新准备 | 当前问题不丢失，明确阻断问题和正文ID；正文接收后才进入相应回复准备/返修，后端与页面/助手一致。 |
| 问题原文保存改变→关联待核对→恢复有效关联 | 普通完整页、阶段页、底部目录无无效例外入口；正常解释型作者例外继续可用。 |
| A页/编辑器B→列表切换或取消→交接/重试→关闭重开 | 所有可见内容和动作项目一致，取消与草稿保护有效；同编号不拼接不同项目。 |
| 包含子文件候选→完整审核PDF→接收→备份精简→自动更新 | 支持的包含语法均实际注入候选，源码/方案/定位对应；精简后仍生成正确文档，无归档字段错误。 |
| 新批次复用1/a→另一主文档→接收/更新/定位 | 不继承旧批次PDF关联，不改旧PDF文件；新的关联经明确生成建立，旧版定位保护保持。 |

完成标准是五批及其受影响消费者、上述组合链均达到可用终点，保留真实首败与修后结果，最终diff中不新增无依据兜底/异常吞没/通用框架。总控收到完整冻结包及全部租约后集中审核最终diff、必要调用链及有效原证据，仅补独占未覆盖缺口，不重复Terra有效测试/UI；失败一次交完整返修包给原Terra，通过后再派发行。本轮必要UI与真实TeX编译已完成，范围、首败及桩限制见execution和本节顶部审核结论。

每个成功完整功能批普通commit/push origin master:master/fetch核HEAD==origin/master；精确stage本批及支持docs，保留范围外修改。远端前移、Hook、权限或需冲突整合时停止相关动作并升级，不reset/rebase/merge/force/换remote。全部功能最终审核通过后，沿原流程执行必要版本/MCP/运行资源与测试入口闭包、隔离MCP两项及发行工具十三项、一次scripts/build.py构建、附注tag/正式Release三附件及同VSIX无force安装；预期0.9.86须实际预核，不预占或覆盖。总控独立核tag目标/注释、正式API附件摘要与本地包及实际安装登记，三docs集中结案。不做包后冒烟，不重载/重启，不声称活动宿主已加载。

### 实施前检查证据与全程保护

外部证据根`D:/latex-writing-checks/review-pdf-insertion-20261201/AR-audit1`：`frontend-result.json`证I1参数/I2显示/I3项目混用；`backend-result.json`证I1真实后端拒绝、I4依赖标记、I5完整/单问题readiness及I6三个包含语法差异；`frontend2-result.json`证I5实际助手任务及I8队列函数；`backend2-extra.json`证I7实际精简→archived inspect→_render KeyError；`frontend3-result.json`补证完整宿主消息链中I8新批接收仍请求旧文档、I3页面交接读取另一项目。各runner的argv/cwd/stdout/stderr/真实退出与JSON保留。

frontend/backend、frontend2/backend2、frontend3实际均exit1，表示确认红例或报告已观察缺口，不是修后通过，也不是8项都各自独立断言失败。I1初始宿主夹具的TypeError为漏参数后的桩副作用，产品真实错误另由后端Conflict证明。I7仅Git确认元数据使用明确本地桩，实际执行精简与渲染入口，未调用TeX、Git推送或删除；frontend3的备份和PDF进程为无操作/停止桩，无真实AI交接。本轮未进行UI实机验收、TeX实编、实网AI、构建或发行。

业务Python实际child自身正向核FakeHostSession、AR专属根及非默认私有endpoint。真实`D:/Overleaf/TMI-DA-Marked-up Copy`及正文/回复/state/批注/候选/决定/依赖和真实宿主登记均只读。无默认pipe/MCP探测、用户窗口/Default操作、全局配置/技能/TeX写入、任何文件/目录/对象/截图删除或cleanup applyTrue、清缓存、重载重启及性能测试。只读路径查询中有不存在文件路径错误，属检查命令失败，非产品缺陷；原工具输出保留。

## AQ阶段：回复重写、阶段刷新与问题页操作衔接

AQ已完成，执行返修1；[0.9.85正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.85)并安装同一VSIX。唯一构建源码8fe3923a2af8dddb9f503180c15c833a05e6ac15，远端附注tag对象d8ab4ce8a86faa52752e38abe606e9420996b8e9指向该源码，SOURCE-COMMIT/双包SHA一致；总控controller-aq-release-meta.py实际核正式API恰三附件digest与本地SHA、实际manifest及extensions.json的0.9.85/source=vsix/pinned登记通过，exit0。必要版本/MCP两项/发行工具13项、一次构建及同包安装均exit0，预期404与Node DEP0169警告保留。回复全拒后重新准备、相关保存刷新、当前问题精确打开及源码快捷键、显式清筛选与失配目录接线的完整流程及真实界面证据已核，原首败/返修保留；未扩兜底或异常处理，无重复功能/UI/性能或包后冒烟。真实论文/state及候选、批注、决定、依赖未改，未重载或重启，活动宿主加载未知；三docs集中提交同步结案。

AQ1–AQ3及返修1统一最终审核通过，冻结c0f448c5f6cd34d9f27211a57e9e673d3504c496。总控复审返修7文件真实diff和阶段页/原候选页/目录消费者，核AQ-R1-node2工作台3项及宿主3项真实exit0、AQ-R1-ui1/ui2实际鼠标清筛选→打开Q2/c及关联失配目录，两次host/observer/outer均0、Default前中后HWND2885966一致且私有宿主不在Default、已退出；产品字节与冻结源码一致，抽看原筛选可见/清除入口和c页面。原首败与两总控红例保留，复用原AQ后端/MCP、保存刷新及接收/拒绝/源码快捷键有效链，未扩兜底/异常处理或重跑整组。现由原Terra执行AQ4必要发行检查、预计0.9.85实际预核、一次构建、正式Release和同VSIX安装；总控支持plan/index随版本批提交，发行尾留总控独立meta后三docs集中结案。真实论文/state只读，不重载或重启。

AQ首次三批冻结20aeb78beade272fe7d233dbc5c102878285d44e统一审核未通过，执行返修1。总控已审9文件最终diff及必要阶段/保存/目录/快捷键消费者，核AQ1-check1、AQ2-check4、AQ3-node2实际有效结果；AQ2-ui3/AQ3-ui2/ui4的host/observer/outer均0、Default前中后HWND一致、私有宿主不在Default且退出，AQ3-ui4三个产品模块字节与冻结源码一致，抽看Q2/c及问题关联失配页。原四项修复及上述有效证据保留。独占补查发现两项正常衔接缺口：①普通页旧query/kind/notes筛选在phaseOpen继续生效，阶段页却无筛选显示/清除入口，当前问题新候选被隐藏条件挡住；controller-aq-phase-filter.cjs实际createWorkbench消息链复现有b却停scope-only，提示核对筛选而无可用控件，exit1。返修须使阶段页当前筛选可见且可显式清除/修改后打开该问题，或采用经说明的一致可操作语义；保留普通页原筛选、活跃/暂缓及正文先回复，不静默全局清筛选或跳别的问题。原探针断言直接打开b用于证明无出口状态，若修法保留筛选并提供显式清除，修后副本应实操清除再核b，原红例不覆盖。②问题原文失配时阶段页已隐藏“无需正文修改”，底部目录仍给出exception确认命令；controller-aq-question-directory.cjs实际宿主消息链复现reason=关联问题待核对而Q1仍有action=exception，exit1，真实后端question_links不允许按旧问题确认。返修使目录显示关联待核对且不提供无效例外确认，正常正文拒绝但问题身份有效时的作者例外保留。两组原argv/cwd/stdout/stderr/退出在D:/latex-writing-checks/review-pdf-insertion-20261201/controller-aq-*，非真实界面操作。仅补两缺口定向消息链及阶段页筛选清除的正常Development真实鼠标/截图，不重复原后端、备份、UI整组；支持plan/index随成功返修完整批提交，冻结复审后再派AQ4，不提前发行。

2026-12-02用户批准本轮四项缺口及三批方案，明确“按这三批开始修改，重点验证完整流程和真实界面操作，不扩展兜底和异常处理。全部验收通过后按原流程发布安装，暂不重载或重启”。实际基线8d1499752ec2a4e62c7cf9f1dc03ef64917be306，刚fetch核HEAD==origin/master且clean，0.9.84已正式发行安装；AQ执行返修0。总控local/01a212c7-d736-7503-ab7a-9717a426fefb维护完整plan/index、最终审核及独立交付核签，唯一现任Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8连续实施三批、小验收及execution，复用原角色不增代理。三批冻结后总控集中审核，通过后另派一次发行安装，预计0.9.85必须实际预核。

已证缺口：①真实隔离Review的正文接收→回复提出→拒绝后，cards将仅有已拒绝回复的问题标为“本轮审核结束”，readiness仍true，原保存回复未替换，助手因而无重新准备入口；AQ-audit1/backend.py实际exit1，FakeHost/专属根/私有endpoint在实际进程正向核对。②renderRefresh仅将待审正文及当前候选摘录加入reviewFiles，已接收正文保存或关联审稿意见文件保存均不触发cards刷新，阶段停留旧值。③phaseOpen直接取lastRecords第一项，Q2选中而a/Q1与b/Q2新候选并存时实际打开a。④decisionContext无参数优先取workbench.active，问题阶段页仅有repo/owner，源码已有精确候选时快捷接收仍报“接收目标缺少明确 ID/version”。②③④由实际createInlineReview/Workbench消息链隔离复现，entry2/entry3实际exit1；首轮entry因旧测试夹具错误断言顶层问题组必须有parent而exit2，改夹具用段落目录后复现产品问题，原失败保留。源码跟踪亦确认外部review.txt等问题文件缺少相应监听及变化比较。全部原argv/cwd/env/stdout/stderr/退出及JSON在D:/latex-writing-checks/review-pdf-insertion-20261201/AQ-audit1；此为后端/消息链证据，未进行本轮真实界面验收。

- [x] AQ1 第一完整功能批，回复阶段闭环：区分有效已接收、待审与仅有已拒绝历史的回复。必要正文已接收保存且没有有效回复时，恢复现有可撰写回复阶段及原准备入口；保留原拒绝决定、编号、批注及依赖，不自动创建、复活或接收旧候选，不将拒绝当科学问题关闭。已有有效回复与后续被拒候选并存、回复陈旧、多个/共享问题沿精确问题身份判断，不误伤已结束正常状态。修后端cards/必要消费者及AI助手、目录、问题页的实际可执行阶段，不另造持久化台账或新兜底。集中真实后端/MCP定向验证正文接收→回复拒绝→重新准备→新回复生成/接收，原有效回复、共享问题和只读上下文消费者；随后一次完整批普通提交同步。
- [x] AQ2 第二完整功能批，保存到阶段刷新的接线：按当前问题实际关联文件覆盖已接收正文、已保存回复和审稿意见原文，复用现有监听、保存事件、源码/状态版本及阶段重算。不能只把路径加入reviewFiles而留下changedSinceRender无比较依据的空缺；无待审候选时也应看到相关实质变化。保持未保存草稿、批注和作者决定，不自动同步/撤销已接收成果或把保存当接收；问题原文变化按现有精确身份提示核对，不猜新旧映射或改写关联。无关前缀/无关文件不随意改变问题核对状态，多根切换与移除不继续刷新旧项目，不引入轮询/重试/新缓存框架。集中实际宿主消息链及必要后端验证接受后/精简后的正文保存、回复保存、tex/txt/md审稿问题保存、无关文件、未保存输入、跨项目归属。正常Development私有未切桌面真实鼠标操作隔离文件保存及问题阶段显示变化，截图实看。通过后一次完整批普通提交同步。
- [x] AQ3 第三完整功能批，问题页与候选操作入口并统一串联：phaseOpen以当前精确问题的关联候选为目标，按原正文先回复及活跃队列语义进入；当前问题没有可审项保持阶段页并明确说明，不能自动跳别的问题或只取全局第一项。问题阶段页与完整候选页的操作身份分开：完整候选页保留原可见卡优先的既有决定规则；阶段页无候选身份时，编辑器快捷键只使用当前源码中精确、同项目且当前版本的候选，无法确定就说明选择范围，不猜编号或代接收第一项。复用原contextFor/currentFromRecords/决定与导航链，单项、顶部及原编辑器入口保留，取消/草稿/问题选择及较新导航不倒退。集中宿主/客户端消息链覆盖Q2与Q1并存、无关联/仅历史、正文先回复、同编号跨项目、阶段页到正常页及快捷键，同时回归普通可见卡目标规则。正常Development专属profile/pipe、私有未切桌面真实鼠标选问题/重新准备/打开正确候选、实际源码快捷键、接收拒绝并核正文/state和精确方案，逐张实看截图。完整主链应覆盖正文接收→回复拒绝→阶段恢复→重新准备→本地确定候选出现→保持所选问题打开→审核接收→相关保存引起阶段刷新；多项目、关闭重开及既有备份精简有效段可组合复用，不冒称所有组合全程鼠标或实网AI。三批完成一次冻结交完整包、全部租约交回，不提前构建发行。
- [x] AQ4 总控统一最终审核及交付：审最终diff、必要调用链、原始有效结果与真实界面/隔离证据，仅补独占未覆盖具体缺口；失败一次完整交原Terra返修，原首败保留。通过后另派必要版本/MCP/运行资源及源码测试入口闭包、隔离MCP两项及发行工具十三项、唯一scripts/build.py构建、附注tag/正式Release三附件与同VSIX安装。总控独立核tag目标/注释、API三附件摘要与本地包、实际manifest/extensions.json登记，plan/index/execution集中结案。复用有效测试/产物，无包后烟或重复UI/性能，不重载重启，不声称活动宿主已加载。

普通Windows D:/GitRepo/texscholar，非Pi/Herdr/容器/worktree；master跟踪origin/master，origin https://github.com/zlinkw/texscholar.git。各成功完整功能批精确stage普通commit/push origin master:master/fetch核HEAD==origin/master且clean，写入前核远端未前移；总控支持plan/index随成功功能批纳入，不单做元数据微提交。远端前移/Hook/权限阻断停止相关动作，不reset/rebase/merge/force/改remote。pwsh.exe7、显式UTF8读写回读，Python C:/Python314/python.exe -B -X utf8，Git D:/Git/cmd/git.exe，无sandbox_permissions。证据根D:/latex-writing-checks/review-pdf-insertion-20261201/AQ-*。每业务Python实际child自身正向核FakeHost、AQ专属根和明确非默认endpoint；stdio registrations/CLI project限根，若确需真实隔离HostSession亦须进程内核根/私有端点。正常Development UI按silent-ui-screenshot，用专属profile/pipe及CreateDesktopW私有未切桌面、真实鼠标/键盘和最终磁盘/state证据，记录Default前中后前台与host/observer/outer真实退出，失败不改签。Codex附件、AI响应及无关服务可用披露本地桩，不外发AI、不误称真实服务通过；原AP/AO有效UI与真实bare备份精简按影响复用，无新增性能/阈值/超时/退役变化。

真实D:/Overleaf/TMI-DA-Marked-up Copy全部正文/回复/state/候选编号A/B/C/批注/决定/依赖/P/三稿/暂存和全局宿主登记只读。无真稿MCP/defaultpipe/MCP探测、用户窗口、实网AI/夹具真实gh查询、全局skills/config/TeX写入；无文件/目录/对象/截图删除、清缓存、cleanupapplyTrue或完整finishReview清理。备份如需仅隔离bare，删除消费者只用明确无操作桩，不声称真实删除。总控不自行产品实现后自签；Terra连续完成三批后交包，必要阻断及时升级，非决定性过程写execution；不索取开工回执、不围绕空快照轮询。当前无待用户选择。

## AP阶段：独立问题阶段、批次切换与项目入口

AP已完成，执行返修0；[0.9.84正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.84)并安装同一VSIX。唯一构建源码109589fa9a423004b6ea91a666463a1bf53d3cc7，远端附注tag对象69ee55e7232cfe5430ad2924931ff76c3210ab1b指向该源码，SOURCE-COMMIT/双包SHA一致；总控controller-ap-release-meta.py实际核正式API恰三附件digest与本地SHA、实际manifest及extensions.json的0.9.84/source=vsix/pinned登记通过，exit0。必要版本/MCP两项/发行工具13项、一次构建及同包安装均exit0，预期404与Node DEP0169警告保留。三批正常完整流程有效证据复用；无候选问题页、批次本地依赖/保存基线和跨项目入口已核，不扩兜底/异常处理，无重复功能/UI/性能或包后冒烟。真实论文/state及候选、批注、决定、依赖未改，未重载或重启，活动宿主加载未知；三docs集中提交同步结案。

AP1–AP3统一最终审核通过，冻结26e3a17f010ed7b9c6077bb6bbd3b8b94da7e4d7，执行返修0。总控已审12文件最终差异及阶段页/普通候选页、项目发现/目录/迁移入口和begin/备份投影消费者，核AP1-node5、AP2-check4、AP3-node7与AP3-chain3原始有效结果，复用AP1-ui5、AP3-ui4/ui8正常Development私有桌面真实操作及隔离保护；抽看无候选Q2阶段页和生成回复a后的正常审核页。正文接收→真实隔离bare备份精简→准备并审核回复→备份→新批次沿用稳定块并重用编号，与关闭重开/项目切换组合覆盖，不冒称同场全程鼠标或真实AI。原首败、前台变化失败及夹具修正保留，未发现需新增兜底/异常处理的功能缺口，不重复有效测试或UI。现由原Terra执行AP4必要发行检查、预计0.9.84实际预核、一次构建、正式Release及同VSIX安装；支持plan/index随版本批纳入，execution发行尾留总控独立meta后与三docs集中结案。真实论文/state只读，不重载或重启。

2026-12-02用户批准新一批五项检查结果，明确“按这三批开始修改，重点验证完整流程，不扩展兜底和异常处理；全部验收通过后按原流程发布安装，暂不重载或重启”。基线6110956e71b08aaeb79063fadc28441edd330de3，HEAD==origin/master且clean，0.9.83已交付；AP执行返修0。复用现任总控local/01a212c7-d736-7503-ab7a-9717a426fefb和唯一Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8，不新增角色。总控维护完整plan/index及最终验收，Terra连续完成三批实现、小验收和execution，完整冻结后统一审核；通过后另派一次发行安装，预计0.9.84但必须实际预核。

检查依据：controller-ap-entry2.cjs抽取并执行当前函数，AP-audit-entry2实际输出无待审目录时工作台提示无候选、当前编辑器B但discover仍返回A、空entries的Q2被下拉框排除且选择退回Q1，exit0表示探针完成而非产品通过；无真实UI。AP-audit-lifecycle2实际Review隔离FakeHost两项均失败exit1：begin后edits={}而已登记response_dependencies仍为['1']、readiness被不存在的1阻断；已有稳定块及作者保存修改后begin，新项接收写入成功但旧auto_backup_projection导致auto_backup_projection_error。仅确认投影状态错误，未证明当前保存源码备份因此失败。带response_dependencies的现有登记为已支持状态，不冒称普通项目均有该字段。首轮AP-audit-lifecycle漏固定块精确决定版本而报夹具错误，AP-audit-entry有夹具JS括号语法错误，原失败保留；修正夹具后获得上述真实结果，不改签首轮。各原argv/cwd/stdout/stderr/退出及实际Python child FakeHost/专属根/私有endpoint证明位于D:/latex-writing-checks/review-pdf-insertion-20261201/AP-audit-*，脚本controller-ap-entry*.cjs；代码尚未修改。

- [x] AP1 第一完整功能批，问题阶段独立展示，解决①②：工作台在无待审候选但已有问题阶段时可冷打开、关闭重开并继续准备/更新/核对；问题下拉框保留已登记且当前无关联候选的问题，不无故回退到其他问题。复用既有question_stages/readiness和精确问题身份，分清问题阶段与候选写入上下文，不伪造候选或复用上一项编号来执行决定；没有候选时相关候选写入按钮禁用，真实问题动作仍有入口。保留既有段落/问题两模式、评论列表/AI助手入口、草稿与当前问题及较新导航。集中真实宿主/客户端消息链验证无候选冷打开/重开、空问题选择及准备动作、创建回复后接回正常候选，普通候选路径和脏稿保护受影响消费者；正常Development私有未切桌面实际鼠标核工作台重开和选择空问题/准备，截图实看，不冒称真实AI发送。成功后完整批精确普通提交推送同步。
- [x] AP2 第二完整功能批，批次切换衔接，解决④⑤：明确begin的批次本地字段与稳定问题/块登记、已保存正文及真正备份事务的边界。旧批次数字/字母依赖不能残留成不存在的阻断或在重用1/a后指向无关新项；按既有批次替换契约清除或重建本批依赖，保留稳定问题与块，不猜新旧映射，不让缺失前置变成已满足。新批次的接受/备份投影从本次已保存基线衔接，不沿用旧投影产生假冲突；未备份接收成果和真实在途备份保护保留，不清空ledger或事务，不删除对象。集中实际后端/MCP检验已支持登记、显式begin、新旧session与1/a复用、无关新项不满足旧问题、作者保存变更后新项接收及投影一致，并用隔离bare Git的实际正常备份/精简核结果，不把投影错误直接等同当前保存备份失败。复用未变生命周期/恢复有效证据，不扩大清理或新异常机制。成功后一次完整批提交同步。
- [x] AP3 第三完整功能批，统一项目入口并串联，解决③：工作台、评论列表及相关正常入口按明确目标/当前编辑器或已选工作台项目正确选择和切换；多工作区歧义显式选项目，不能被已有activeScope永久锁在A。项目切换按现有脏稿许可和精确repo/owner/session管理记录、阶段、监听与显示；移除工作区后不继续使用已关闭项目。保留既有显式目标及目录/助手/备份导出入口，不自动重置审核批次或发送AI。集中实际命令/消息链验证A→B→A、显式目标/无活动编辑器、多根选择和取消、问题阶段与同编号隔离及草稿；正常私有Development真实鼠标核关键切换。最终完整主链验证正文接收→真实隔离bare备份精简→关闭/重开无候选工作台→选问题准备回复→本地夹具生成并审核回复→合法新批次沿用稳定块/新编号→项目切换，核保存源码、状态、批注和依赖各自归属；可组合复用已验证段落，不要求同场重复所有组合。版本/MCP/备份/导出仅回归实际共享接口消费者，不跑全仓、性能或实网AI。成功后完整冻结交包，禁止提前构建发行。
- [x] AP4 总控统一最终审核及交付：审最终diff、必要调用链与原始有效结果，仅补独占未覆盖具体缺口；失败一次完整交原Terra返修，成功后另派必要版本/MCP/运行资源与源码测试入口闭包及发行工具检查、唯一scripts/build.py构建、附注tag/正式Release三附件与同VSIX安装。总控独立核tag目标/注释、API三附件摘要与本地包、实际manifest/extensions.json登记，plan/index/execution集中结案。复用有效测试/产物，无包后烟或重复UI/性能，不自动重载或重启，不称活动宿主已加载。

普通Windows D:/GitRepo/texscholar，非Pi/Herdr/容器/worktree；master跟踪origin/master，origin https://github.com/zlinkw/texscholar.git。每个完整功能批写入前fetch核远端未前移，支持plan/index同成功功能批提交；精确stage普通commit/push origin master:master/fetch核HEAD==origin/master且clean，远端前移/Hook/权限阻断停止相关动作，不reset/rebase/merge/force/改remote。pwsh7/显式UTF8读写回读，Python C:/Python314/python.exe -B -X utf8，Git D:/Git/cmd/git.exe；证据根D:/latex-writing-checks/review-pdf-insertion-20261201/AP-*。业务Python每实际child自身正向核FakeHost、AP专属根及明确非默认endpoint，stdio registrations/CLI project限根；真实HostSession若确需单独隔离亦需正向证明。UI按silent-ui-screenshot正常Development、专属profile/pipe、CreateDesktopW私有未切桌面、真实操作截图实看，记录host/observer/outer真实退出与Default前中后前台；任一失败保留，不将CLI0冒称整体通过。

真实D:/Overleaf/TMI-DA-Marked-up Copy全部正文/回复/state/候选编号A/B/C/批注/决定/依赖/P/三稿/暂存及全局宿主登记只读，无真稿MCP/defaultpipe/MCP探测、用户窗口、实网AI/夹具真实gh查询、全局skills/config/TeX写入。无文件/对象/截图删除、cleanupapplyTrue/清缓存、性能测试/阈值/超时或退役修改；备份删除消费者只用已披露无操作桩，不冒称真实删除，Git推送限隔离bare。原AO3-ui7非预期只读gh404及前台变化失败保护继续有效，不重做历史证明。三批连续实现、小验收、提交后整包交回全部租约，再由总控集中审核；重大阻断及时升级，其余按全局事件协调规则完整交包，不索取启动回执、不轮询空闲。

## AO阶段：剩余功能接线与状态生命周期闭环

AO已完成，执行返修1；[0.9.83正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.83)并安装同一VSIX。唯一构建源码7efc188c5771e8fcfa8ec976452cd80a60725b8b，远端附注tag对象ac74775d6a777603146dfc1980b2c4be6f3b4016指向该源码，SOURCE-COMMIT/双包SHA一致；总控controller-ao-release-meta.py实际核正式API恰三附件digest与本地SHA、实际manifest及extensions.json的0.9.83/source=vsix/pinned登记通过，exit0。必要版本/MCP两项/发行工具13项、一次构建及同包安装均exit0，预期404、TLS查询首败与Node DEP0169警告保留。三批及返修1正常完整流程有效证据复用；依赖状态、按问题推进和核对标记、助手共同接线、审核页备份和导出已核，不扩兜底/异常处理，无重复功能/UI/性能或包后冒烟。真实论文/state及候选、批注、决定、依赖未改，未重载或重启，活动宿主加载未知；三docs集中提交同步结案。

AO1–AO3统一最终审核通过，冻结7ebd9e8d9701200da7de45f8d50c68ebade758be，执行返修1。总控复审返修实际diff及两个导航消费者，AO-R1-check2/controller原四红例均进入Q3/b、真实exit0，workbench四项定向exit0覆盖范围排除、无候选准备/正文阻断、定位冲突及问题顺序；未新增异常捕获、依赖或性能要求。复用已核AO1后端/MCP/真实bare备份精简、AO2私有界面及AO3助手、备份导出、续链有效证据，不重复UI或整组。总控曾误猜返修统一run/stdout及不存在的review_queue.js，随后按实际controller/workbench分项原日志与当前文件核对，不当产品失败或通过。现由原Terra执行AO4必要发行检查、预计0.9.83实际预核、一次构建、正式Release及同VSIX安装；支持plan/index随版本批纳入，execution发行尾留总控独立meta后与三docs集中结案。真实论文/state只读，不重载或重启。

AO首次三批冻结3c60de7882be1945d6c14872f52b830484524e9a统一审核未通过，执行返修1。总控已审16文件最终差异及必要消费者，核AO1后端/MCP和真实隔离bare备份精简、AO2消息链/私有界面、AO3助手/备份导出及续链有效证据；原首败、AO3-ui7非预期只读GitHub查询404及ui8隔离修正保留。新增正常导航回归：nextQuestionItem在eligible无匹配时按phase直接停留，使有现存候选但被暂缓或当前筛选排除的下一问题仍截住推进。controller-ao-navigation.cjs实际createWorkbench单项/批量消息链，对暂缓和搜索筛选四组合均复现停Q2而非可审Q3，真实exit1；原argv/cwd/stdout/stderr在D:/latex-writing-checks/review-pdf-insertion-20261201/controller-ao-navigation。返修仅区分真正无候选准备/阻断阶段与已有候选主动排除范围，保留正文先于回复、共享问题、筛选/暂缓、草稿及较新导航；补四原红例及真正无候选准备/阻断的有界回归。原有效AO1/AO3和无布局变化UI证据复用，不重复整组，不提前发行。支持plan/index随成功返修批集中提交同步，冻结后总控复审再派AO4。

2026-12-01用户批准七项排查结果及三批完整计划，明确“开始”。目标仅修正常功能、接线与顺序，不扩展兜底/异常捕获/重试/超时/性能或全仓重构。基线0df3079c2946a64f8957c1ad397dcea74c159197，当前HEAD==origin/master且clean，0.9.82已正式发行安装、AN执行返修2已结案；AO执行返修0。按下列三批连续实现、集中验证并各自提交同步；完整冻结交总控统一最终审核，通过后另派一次正式发行同包安装（预计0.9.83，实际预核），暂不重载或重启。无待用户选择。

七项已批准缺口：①nextQuestionItem仅找现存候选，Q1回复接收后跳过正文已接收但无回复候选的Q2，进入Q3；真实工作台消息链内存夹具已复现active=b/Q3且无responsePhase。②cards将已拒绝旧回复计入needs_review，旧回复拒绝→正文更新→新回复接收后仍为回复待更新；D:/latex-writing-checks/review-pdf-insertion-20261201/AN-audit-rejected真实后端exit1，日志和FakeHost/根/私有endpoint证明保留。③sync_block生成内容已变化的新版时未传播deps陈旧；④普通正文依赖项成功返修后未解除旧freshness，后续精简仍被排除；AO-audit-dependencies实际后端两项均失败exit1，原argv/cwd/env/stdout/stderr/child-proof在同名目录，产品源码未改。⑤chooseTask的response分支提前handled返回，跳过共同queued(true)及版本/聊天目标准备；首次startup configure(connect=false)已核connected=false/config未创建，非真实MCP调用。⑥finishAction及exportCleanSource依赖activeTextEditor，审核页无活动源码编辑器时拿不到已有项目；备份实际入口函数内存调用已拒绝，导出同条件静态核实，尚非真实UI结果。⑦questionRows的snapshot仅entries，阶段/就绪变化可保持旧“本轮已核对”；实际questionRows及sameQuestionSnapshot内存检查已复现可撰写回复→正文待处理仍equal。①⑤⑥⑦原始结果在总控聊天，不能伪称均有磁盘日志或UI通过；⑦初次抽取函数误含下一const导致SyntaxError，修正夹具边界后真实复现，非产品失败。必要源码按需读取，不重灌AN历史。

- [x] AO1 第一完整功能批，处理②③④：后端当前问题阶段以有效回复和实际接收正文判断，已拒绝/已被替代的历史回复保留身份、内容和决定，不持续将当前有效已接收回复判为待更新；保留仅有拒绝记录、旧有效已接收回复仍陈旧、多回复/多问题的现有真实语义。各种上游候选有效内容变化（AI返修、页面编辑、手动/自动同步）一致传播下游需复核，依赖链不漏；成功按当前依赖返修的普通正文解除对应旧陈旧标记，下游尚未返修的标记保持，后续依赖变化仍能再次标记。复用现有版本/CAS/deps/freshness，不新增另一套台账或无意义哈希；仅位置/锚点移动不当成内容变化。保留作者接收与科学事实核对独立，不能自动撤销已接收正文或把同步当作科学适配。集中定向实际后端/MCP测试：旧回复拒绝→正文再接收→新回复接收后的正确阶段；A→B→C依赖同步/返修/再次变化及独立项；最终接收→隔离bare Git备份和精简仍贯通（不删除对象），原B/C与隐式单方案事实和批注保护复用或仅补实际受影响消费者。通过后一次普通commit/push/fetch。
- [x] AO2 第二完整功能批，处理①⑦：导航返回精确问题及其可执行阶段，不能只找有候选的条目。Q1结束后Q2无回复候选但已就绪应停在准备回复；Q2阻断时显示准确阶段及编号，不悄悄跳过，不无意义循环。单项/顶部/批量/编辑器决定按用户选中问题、问题表顺序共用计算；保留筛选/暂缓/共享问题/较新导航及草稿边界，手动上下项原语义保持。“本轮已核对”与阶段/就绪及实际相关内容协调，实质变化转需复核，无关前缀/单纯位置移动不随意清除；核对标记不等于作者接收或科学问题关闭。集中工作台实际消息链/目录/客户端回归及正常Development私有未切桌面实际鼠标验证三问题交错：候选审核→无回复准备→阻断、共享问题与两模式必要展示，不重复旧完整UI清单。通过后一次完整功能批提交同步。
- [x] AO3 第三完整功能批，处理⑤⑥并整体串联：AI助手先选精确问题/阶段，再复用共同连接、实际版本核验、任务预览和聊天目标选择；取消不意外连接/附件，保持普通润色/选区及显式goal路径，不自动发送AI或接收。工作台备份携带明确repo/owner，命令面板在工作区解析/选择项目；导出沿一致项目上下文，不因审核webview焦点要求额外打开tex。多工作区不猜，原未保存编辑/暂存/私有远端/事务/安装版本边界保留；项目选择是正常入口接线，不新建兜底框架。集中验证首次/已有连接、精确问题四阶段与已完成提示、版本提示和聊天目标、取消及脏稿；正常Development实际鼠标审核页焦点下备份到隔离本地bare远端、导出到隔离新目录、AI助手选择及附件准备，检查磁盘/state与界面结果，Codex/AI响应仅明确本地桩，不外发AI。最终连续主链：正文B/C接收→真实隔离备份精简→准备/生成回复→拒绝旧回复/正文再变→新回复接收→下一问题无候选准备→回复更新，必要原有效部分复用、变化部分补验；依赖链由AO1后端覆盖，不强制每个组合都UI实操。PDF/翻译/动态摘录/导出/恢复仅按实际共享接口影响补有界回归，其他原有效证据复用，不重跑全仓。通过后一次功能批提交同步，三批完整冻结交包，不提前发行。
- [x] AO4 总控统一最终审核及交付：审最终真实diff、必要调用链和原始结果，仅补独占未覆盖缺口，失败一次完整交原Terra返修。通过后原Terra另接必要版本/MCP/runtime/源码测试入口闭包与发行工具检查、唯一构建、正式Release和同VSIX安装，总控独立核交付meta并plan/index/execution集中结案。无包后冒烟/重复有效功能/性能/清理，不自动重载或重启，不称真稿已操作或活动宿主已加载。

现任总控local/01a212c7-d736-7503-ab7a-9717a426fefb，唯一Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8，复用现任不增代理。总控维护plan/index、最终diff与独占缺口；Terra维护execution现任指针、租约、真实返修/失败及实现/小验收。此支持增量随AO1成功功能批提交，不元数据微提交。普通Windows D:/GitRepo/texscholar非Pi/Herdr/容器；master跟踪origin/master，首次写入前fetch核远端未前移，各完整批精确stage普通commit/push origin master:master/fetch确认一致clean；前移/Hook/权限阻断停相关动作，不reset/rebase/merge/force/改remote。pwsh7/显式UTF8读写回读，Python C:/Python314/python.exe -B -X utf8，Git D:/Git/cmd/git.exe。证据根D:/latex-writing-checks/review-pdf-insertion-20261201/AO-*；各实际业务Python child自身正向核FakeHost、AO专属根及明确非默认endpoint，真实隔离HostSession亦正向核根/端点；stdio registrations/CLI project限定根。必要私有桌面UI按silent-ui-screenshot实点及截图实看、Default/前中后前台保护、host/observer/outer真实退出，不将任一失败改签；已知AN UI前台变化及夹具首败历史保留，不借新批重做历史证明链。真实D:/Overleaf/TMI-DA-Marked-up Copy全部正文/回复/state/候选编号A/B/C/批注/决定/依赖/P/三稿/暂存和全局宿主登记只读，无真稿MCP/defaultpipe/MCP探测、用户窗口、实网AI、全局skills/config/TeX写入；不删除任何文件对象截图、不清缓存/cleanupapplyTrue，不新增/修改性能测试、阈值、超时或退役。Git备份/首次连接均限隔离仓库/独占CODEX_HOME；不运行完整finishReview清理，只对正常路径使用已披露删除无操作夹具且不冒称真实删除。重大阻断及时消息，其余三批完整冻结交包后总控按事件接续，无需启动回执或逐项唤醒。

## AN阶段：正文到回复完整流程承接优化

AN已完成，执行返修2；[0.9.82正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.82)并安装同一VSIX。唯一构建源码e23f9e0fef16e5415b9d82b63d7a03aebf60a69d，远端附注tag对象9310472b4afdb17edf6d1576cfbbbdfca7054bd9指向该源码，SOURCE-COMMIT/双包SHA一致；总控controller-an-release-meta.py实际核正式API恰三附件digest与本地SHA、实际manifest及extensions.json的0.9.82/source=vsix/pinned登记通过，exit0。必要资格/MCP两项/发行工具13项、一次构建及同包安装均exit0，原首败与Node DEP0169警告保留。三批及两次返修的正常完整流程有效证据复用，无重复功能/UI/性能或包后冒烟，无新增兜底和异常处理框架。真实论文/state及候选、批注、决定、依赖未改，未重载或重启，活动宿主加载未知；三docs集中提交同步结案。

AN1–AN3统一最终审核通过，冻结deabaf3619d1e8e67546122962225d51cb493cba，AN执行返修2。总控复审R2实际diff及原controller红例/定向命令exit0：已完成问题明确提示本轮结束，并复核session/SHA，不生成附件；四条有效阶段路径与原草稿保护保留。复用原三批后端/MCP、真实隔离bare备份精简与AN-ui7连续流程，以及R1-check2/node4/UI14有效证据；实看R1精确问题/阶段选择截图。新增判断均服务批准的正常流程，无新增兜底框架、异常捕获、依赖或性能要求。总控曾误猜R2统一stdout.log不存在，已按实际controller/targeted分项日志核对，非产品失败。下一步原Terra执行AN4必要发行检查、一次构建正式Release并同包安装，预计0.9.82但实际预核；不重复有效功能/UI或包后冒烟，不重载或重启，真实论文/state只读。

AN-R1冻结757908e7e752c753432a87e6d239d4245ec13222复审：三处原缺口已修，实际单方案两种精简/MCP回读及回复生成、同版本宿主消息到真实按钮双向更新、AI助手精确问题/阶段路由证据通过；复用AN完整流程及R1-ui14有效隔离交互，原失败保留。另发现正常可选的“本轮审核结束”问题仍被新助手入口路由为prepare，随后被可撰写回复阶段校验拒绝。总控controller-an-completed-question.cjs实际hostFixture命令链复现未变化问题报“正文条件或回复状态已变化”，附件0，真实exit1；原工具输出保留总控聊天，脚本在既有证据根。AN执行返修2，仅补已完成阶段的明确正常处理和定向命令覆盖，不自动重新生成/接收，不重跑有效UI或三批整组；冻结后复审再发行。

AN首次三批冻结560e0fd3e22c2f8b472bbe1fcb5f0efebae46672最终审核未通过，AN执行返修1。总控审16文件实际差异及接收事实→精简→就绪、宿主/导航/页面与任务入口链，复用AN1/2/3有效结果；实看AN-ui7准备回复截图，保留UI4/6前台变化失败及UI7最终通过的真实限制。三个正常功能缺口：①合法隐式单方案接收未显式传option时，原_decide允许且不会写accepted_option，retain_accepted_fact却以该字段为必要条件，实际compact_automatic内存夹具仍复现ready:true→false，接收事实空；不能猜多方案结果，须按原单方案契约准确保留。②当前回复同version的response_readiness变化，sync只发directory/feedbackRows/questionRows/pdfStatus/notes，未把新状态送达当前页面data；实际createWorkbench内存消息链确认无就绪更新消息，段落按钮仍用旧状态，需保留草稿的即时更新。③AI助手response任务仅改TASKS.goal字符串，chooseTask仍按文件/选区、未取得精确问题/阶段，新增测试仅断言文案，未实际接通批准的阶段上下文和任务分流。上述纯内存输出只在总控聊天保留、不伪称磁盘日志；源码总控未改。原Terra集中修三处并补实际消费者及AI助手私有界面入口验证，其他完整流程有效证据复用，冻结后复审，不提前发行。

2026-12-01用户审核五项只读检查方案后明确批准“分三批开始修改，重点验证完整流程，暂不扩展兜底和异常处理；全部验收通过后按原流程发布安装，暂不重载或重启”。本轮完整目标为正常功能及入口接线顺序，不做全仓重构、异常处理审计或新兜底。基线ad058ad7066b7ef7f09fcae1bdc3998a2627aef6，HEAD==origin/master且clean，当前0.9.81已发行安装。AN执行返修0，历史AM返修1保留；无待用户选择。

只读依据：实际函数内存夹具确认compact_automatic将已接收正文versions置空并移除方案后，response_readiness从ready变为等待该正文；真实工作台消息内存夹具确认Q1回复接收后，在Q2正文/Q3回复都待审时跳到Q3的b而非Q2的2。两次均不触文件/宿主，仅本聊天保留实际工具输出。另审到response_readiness未完整传至页面/目录/批量选择、已接收回复需复核但阶段仍可为本轮审核结束且缺后续入口、AI助手回复任务与批注交接未统一阶段上下文。翻译/PDF/导出主链本轮无优先重做依据，仅回归实际受影响消费者。

- [x] AN1 第一完整功能批：接收事实与备份精简衔接。复用现有审核状态和已核检查点，保留回复流程实际需要的最小接收身份、所选A/B/C及对应已保存正文关系，候选历史仍可按现有生命周期精简；不复制全量state、不为此永久保留全候选历史、不新增通用凭据/缓存平台。自动及作者主动成果收尾精简之后，回复准入、按需MCP当前正文/接收方案与相关稳定块仍能衔接；依赖包含精确问题推导及显式deps，既有摘录/迁移proof/历史只读契约保持。正文后来变化仍需复核，不因Git成功认定正文未变；不推测补造真实旧记录的接收方案。集中验证实际接收B/C→真实隔离本地Git备份检查点→实际精简→准备/生成回复的正常链，并核现有必要批注/依赖、手改/暂存保持。一个成功功能批提交推送fetch，未通过不提交成功批。
- [x] AN2 第二完整功能批：阶段数据与导航统一。后端同一回复就绪结果贯穿inspect/cards/MCP、页面数据包、目录、问题卡、顶部/单项及批量选择，明确等待正文、待适配、可审核；旧内容和作者批注仍可查看记录，不以临时静默剔除所选项改变批量语义。工作台单项/批量/顶部、编辑器接收拒绝及下一项入口复用一处适用的导航计算，按当前问题剩余正文→本问题回复→问题列表下一问题推进，尊重用户手选问题、筛选和暂缓，不按数字/字母混排替代问题顺序。手动上下项原有筛选语义保留，明确哪些为决定后自动推进，不能让改导航扩大接收范围。集中验证Q1回复→Q2正文而非Q3回复、共享问题选择、单项与批量一致、无回复准备阶段、未就绪项的展示/选择/按钮一致、草稿及较新显式导航保护；不改变已有后端事务/宿主保护。一个成功功能批提交同步。
- [x] AN3 第三完整功能批：回复更新和AI入口闭环。正文后来变化使既有已接收回复进入“回复待更新”而非同时显示审核结束；提供按现稿更新回复操作，以已保存回复为基准建立新的待审候选，保留旧接收记录，不自动覆盖、撤销接收或发送AI。待审旧回复继续原编号返修；已接收内容的新修改按既有新编号契约，不混淆两种情况。工作台准备/更新回复、AI助手回复任务及所选批注交接按精确问题共用阶段上下文，携带实际接收结果、当前保存正文及相关作者批注；未完成正文时引导准备正文返修任务，不误授权回复生成。普通润色/选区上下文用法保留，不向read_context重复注入整份协议，不猜问题关联。集中执行完整正常链正文B/C接收→后台备份和精简→准备/生成回复→回复接收→正文再变及新正文接收→更新回复待审→下一问题，必要地方用真实MCP/宿主调用、正常Development专属profile/pipe和私有未切桌面真实鼠标，检查界面与最终源码/state实际结果、截图实看。实际AI输出用明确本地夹具，不外发真实AI；隔离本地bare替代真实远端。旧翻译/审核PDF/动态摘录/导出/备份有效证据复用，仅共享字段或接口实际受影响的消费者补有界回归，不强制全功能重跑。一个成功完整功能批提交同步，三批全部冻结交总控，不提前发行。
- [x] AN4 总控统一验收及一次交付：三批全部完成后审最终diff/调用链与实际完整流程，仅补具体未覆盖风险；源码新增判断/抽象仅服务五项正常流程，不扩兜底/异常捕获/重试/超时/性能。审核明确通过后原Terra另接发行任务，必要版本/MCP/运行资源及源码测试入口闭包和发行工具检查、唯一构建、正式Release及同一VSIX安装（预计0.9.82，实际预核冲突）。总控独立meta核对与三docs集中结案，不重复有效验证/构建或包后冒烟，不自动重载或重启、不称真实项目已执行审核。

现任总控local/01a212c7-d736-7503-ab7a-9717a426fefb，唯一Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8，复用现任不增代理。总控维护plan/index及最终审阅，支持增量纳入AN1；派发后Terra连续独占产品/测试/UI/隔离配置/execution/Git，按三批各自完整功能集中验证、精确stage普通commit/push origin master:master/fetch核一致clean，最后完整冻结交包并交回全部租约。普通Windows仓库非Pi/Herdr/容器；远端前移/Hook/权限拒绝停相关动作，不reset/rebase/merge/force/改remote。pwsh7/显式UTF8读写回读，Python -B -X utf8；每实际业务Python child正向核FakeHost、AN专属根和明确非默认endpoint，涉及真实隔离HostSession时亦在实际child核私有端点/根，不把未核子进程冒签为通过。证据D:/latex-writing-checks/review-pdf-insertion-20261201/AN-*保留argv/cwd/相关env/stdout/stderr/真实exit及首败。只跑受影响正向定向用例，不新增性能/更改超时或退役，不误跑完整备份清理。真实D:/Overleaf/TMI-DA-Marked-up Copy所有论文/state/候选编号A/B/C/批注/决定/依赖/P/三稿/stage和全局宿主journal只读；不真稿MCP/默认pipe探测、用户窗口、实网AI、全局skills/config/TeX写入，不删除/清缓存/cleanupapplyTrue。事件驱动，无需启动回执或中间逐项消息；重大阻断及时报告，其余三批完整交包后总控接续，无在途后才释放租约。

## AM阶段：正文接收后撰写回复与按问题推进

AM已完成，执行返修1；[0.9.81正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.81)并安装同一VSIX。唯一构建源码45f2b39a555de98febea930c3288f437ea20c735，远端附注tag对象7925df68064f0695824c2c344945570c55d63f39指向该源码，注释SOURCE-COMMIT/双包SHA一致；总控controller-am-release-meta.py实际核正式API恰三附件digest与本地SHA、实际manifest及extensions.json的0.9.81/source=vsix/pinned登记通过，exit0。必要资格/MCP两项/发行工具13项、一次构建及同包安装均exit0，原首败与Node DEP0169警告保留。复用AM/R1后端、导航与正常Development真实交互有效证据，不重复构建/功能/UI/性能或包后冒烟。真实论文及state、候选、批注、决定和依赖未改，未替作者执行当前问题审核；未重载或重启，活动宿主加载未知。三docs集中提交同步结案，无在途或待用户决定。

AM最终审核通过，冻结28fc1b00cb5f196a965f3b09df4bc9dbbfe10d8f，HEAD==origin/master且clean，执行返修1。总控复审R1实际diff：优先精确questionPosition且包含当前项，再回退真实关联问题；原独占共享问题红例现在Q2→3 exit0，AM-R1-check五项通过并覆盖无效/空选择后备、最后正文的正确回复阶段、较新导航及筛选/批量。复用AM-check8十三项/check9一项/node4十二项、ui12实际正常Development消息/鼠标和状态证据；总控实看ui-877d454ea6574665ac28766456d8489f.png的就绪/准备入口及ui-695a40c6f3e24e5ba9472cb213fe1d84.png的精确问题作者QuickPick，原失败与隔离桩范围保持。实际准入贯穿后端提案/决定与MCP只读上下文，已接收结果/例外与旧回复保留，不将审核结束等同科学问题关闭；新增判断与事务/宿主边界有实际消费者。总控只读曾误猜AM-R1-check/stdout.log及AM-ui12/argv-proof.log不存在，后按实际文件名读取1-stdout.txt和child-proof.log，不视作产品失败或补跑理由。下一步AM4必要发行检查、一次构建/正式Release/同包安装，不重复有效功能/UI/性能或包后冒烟；真实论文及审核状态仍只读，暂不重载或重启。

AM首次冻结af66dbc8b19d3f2bf85858bbfc72fba5e7b1854a最终审核未通过，执行返修1。总控审18文件实际差异及后端/MCP/宿主授权/界面消费者，复用AM-check8十三项、check9一项、node4十二项和ui12有效证据；新增独占controller-am-shared-question.cjs真实工作台消息链复现共享正文关联Q1/Q2、作者当前选择Q2后接收1，实际误跳Q1的2而非Q2的3，exit1。原因decideAndAdvance直接取包含当前项的第一问题，未优先现选questionPosition；需沿精确已选问题推进，并保留该问题不存在/不含此项时的合理后备与已有导航/筛选保护。源码未由总控修改，首败原始log/exit及脚本在D:/latex-writing-checks/review-pdf-insertion-20261201/controller-am-shared-question*；暂不发行，原Terra修复并仅补受影响共享问题及导航边界，完整冻结后复审。

2026-12-01用户批准方案并要求“开始”。按精确审稿问题关联，必要正文修改全部由作者接收并保存后，才生成、返修和审核相应回复候选；原始审稿意见与作者批注始终可查看、记录。“本轮审核结束”不代表科学问题关闭。基线d353ba809e574ca283a598bb4ee4b8cafdbf11bb，HEAD==origin/master且clean；当前已发行安装0.9.80，本批完成审核后按原流程一次发行安装（预计0.9.81，实际预核冲突），暂不重载或重启。AM返修0，当前无待用户选择。

- [x] AM1 统一后端准入与AI上下文：复用现有问题精确身份、deps、版本和源/state事务，建立正文待处理→正文审核中→可撰写回复→回复审核中→本轮审核结束的派生阶段。回复必须基于实际保存且作者选择的A/B/C结果，全部必要正文已接收；部分接收、拒绝后未返修、暂留、冲突、陈旧依赖给出精确阻断编号。无关联不得猜配或仅靠省略deps绕过，显示关联待核对；保留无审稿问题的普通写作路径。作者可显式确认“无需正文修改，直接回复”，使用既有状态和CAS记录必要授权，AI不能自授例外。旧回复保留编号/选项/批注/决定/依赖，未满足条件时等待正文或重新适配，不自动迁移、接收或删除。后续正文实质变化使相关回复需复核，已接收回复也可见提示，不回滚已保存正文。生成/返修/MCP、单项/顶部/批量决定共用负责边界的条件，禁止同批未来正文决定或空deps绕过；保持原批量事务契约及失败不部分写入。更新writing-guide中“基于实际候选写回复”为基于已接收保存正文，协作指引与按需上下文保持单一权威、窄范围。
- [x] AM2 自动导航和界面完整接入：正文决定后优先同问题剩余正文；最后必要正文接收后进入该问题回复阶段，没有候选则显示“准备撰写回复”，用户触发准备交接而不自动发送AI；回复审完进入下一问题。尊重正文/回复及当前队列筛选，不静默跨筛选切换；正文筛选下提示回复已就绪。暂留/冲突/依赖阻断显示原因，不循环跳转。两审核模式、底部目录、旧批注交接、顶部和批量入口使用同一阶段；等待回复仍可查看原内容和作者批注，不能绕过接收保护。作者解释型例外入口明确可见，保留草稿、较新导航意图、session/版本及宿主保护；复用当前页面与命令，不新增重复问题台账。
- [x] AM3 完整功能批集中验证与冻结：实际后端/MCP及宿主链覆盖部分接收、B/C接收、多个/共享问题依赖、拒绝/暂留/冲突、后续源变化、既有回复保留、解释型作者确认与AI不可代授、混合批量不绕过、无关联及普通写作兼容；导航核同问题优先、无回复准备入口、筛选约束、不循环及草稿/较新导航保护。正常Development专属profile/pipe、私有未切桌面真实鼠标核正文接收→回复就绪→准备交接/已有回复审核→下一问题，及阻断/例外入口和两模式必要显示，实际结果与截图实看；全部业务Python实际子进程正向断言FakeHost、AM专属根及明确非默认endpoint。仅运行受影响定向用例，不误跑已有性能/完整备份清理；保存首败、实际argv/cwd/env/stdout/stderr/退出。完整差异简查新增校验/抽象是否必要，成功后连同总控plan/index支持增量、execution一次普通commit/push/fetch同步冻结交包，不按helper微提交。
- [x] AM4 总控最终审核及交付：审冻结实际diff、共享条件消费者和证据，仅补具体未覆盖风险；不自实现自签。通过后另派原Terra做必要版本/MCP/资源及发行工具检查、一次构建、正式Release及同VSIX安装，总控独立交付meta核对并三docs集中结案。不重复有效功能/UI或包后冒烟，不自动重载或重启，不称真实论文流程已执行。

现任总控local/01a212c7-d736-7503-ab7a-9717a426fefb，唯一Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8；复用现任，无新代理。总控维护plan/index及最终审阅；派发后Terra独占产品/测试/UI/隔离配置/execution/Git，总控停止冲突写测，完整冻结交包返还租约后接续。证据D:/latex-writing-checks/review-pdf-insertion-20261201/AM-*；普通Windows非管理沙箱，pwsh7/UTF8/Python -B -X utf8，精确stage普通commit/push origin master:master/fetch核同步clean，远端前移或Hook/权限拒绝停相关动作，不reset/rebase/merge/force/改remote。真实D:/Overleaf/TMI-DA-Marked-up Copy的论文、审核state/编号/A/B/C/批注/决定/依赖/P/三稿/stage与全局宿主登记只读，不真稿MCP/默认pipe、用户窗口、实网AI、全局skills/config/TeX写入，不删除/清缓存/cleanup、不新增性能或改变超时/退役。先AM1–AM3完整交包，不提前构建发行；事件驱动交接，无需启动回执。

## AL阶段：注入候选范围与TeX结构协作指引

AK+AL已统一完成并以[0.9.80](https://github.com/zlinkw/texscholar/releases/tag/v0.9.80)正式发行、同包安装。唯一构建源码4207b2aea6960fcec0bf5ca587441b9247909f23，远端附注tag对象70facb5f86c9b8938782edc3131eda728fa348c7指向该提交，注释双包SHA一致；总控controller-al-release-meta.py实际核正式API恰三附件digest与本地SHA、实际manifest及source=vsix/pinned登记0.9.80均通过，exit0。构建/同包安装、发行MCP两项及工具13项exit0，原失败及Node DEP0169警告保留；复用AK四项/177和178两入口实际编译与PDF、AL四项真实MCP规则/回执消费者，不重跑功能/UI/编译/性能/包后冒烟。AK/AL执行返修0，AI上线现场回归1仍保留。真实论文、状态、候选、批注、决定及依赖未改、真稿PDF未刷新，state快照后变化及科学引用未核验的局限保持。未重载或重启，活动宿主加载未知；三docs集中提交同步结案，无在途或待用户决定。

AK+AL统一最终审核通过，冻结6f0e7af7ccd407ca22645b4eff7675043ba69cc9，HEAD==origin/master且clean，AK/AL执行返修均0，原AI上线现场回归1保留。总控审AL七文件diff和initialize短提示→core单处详情→模块/回执/写作与feedback消费链，实际权限、按需读取及已有块/句中插入语义保留，无全局规则变更或强制编译；核AL-check3四项真实Server.message/stdio/prepare_block与陈旧拒绝exit0，FakeHost/专属根/私有endpoint和子进程registrations/project限制已核。复用AK-check7、green5/6双入口编译及PDF图，不重复测试/UI/编译；仅新增提示不能保证AI无错，合法独立候选仍由生成器正确呈现。下一步AL3一次必要发行检查/构建/正式Release/同包安装，暂不重载或重启，真论文及PDF仍未写。

2026-12-01用户要求完善插件注入上下文，引导AI减少同类错误；AL为当前AK修复的后续完整小功能批，一并验收后一次发行安装0.9.80（届时核实际冲突）。本次AK根因属生成器误判合法范围，指引不能把责任转给作者/AI或要求放弃合法独立插入。AK冻结a32aac268c9d04c9c64461a1efe2f75e42a5b659，HEAD==origin/master且clean，最终diff/必要链和AK-check7四项及green5/6两入口exit0证据已审；总控实看render6第9页，178 A/B/C和相邻替换独立。AK上线现场回归1保留，AK/AL执行返修0。

- [x] AL1 原Terra按实际MCP初始化instructions、get_instructions core的collaboration-guide及写作/交接消费链，补最短充分、单一权威的候选范围与TeX结构规则：先按需读取当前源/相关稳定块与版本/原批注，来源上下文不是修改授权；独立段落新增选安全slot，句中插入保持原句/所属块，保留完整分组/环境/宏参数，不凭空行/旧偏移猜结构。沿prepare_block预览→返回block_id及源/state版本核验，不手写块标记/状态，不为已有明确授权重复询问。实际范围重叠时读精确existing项决定返修；仅PDF比较上下文相交的独立候选保持编号/A/B/C，不合并/扩大修改/清缓存/手改论文规避生成器错误。候选写入与接收区分，保存后按实际返回核对，不新增每次普通改文自动编译要求或通用结构验证平台。
- [x] AL2 有界实际消费者验证：Server.initialize/get_instructions core首读确实获得指引，适用writing/feedback或实际交接入口按既有路径取得，无重复大段注入；known_rules回执省略已知模块、版本变更会重取的原契约保持。测试覆盖可达传递和关键语义，不只对静态文件grep，也不重跑无关功能/UI/性能。只改提示/文档或必要工具描述与消费者，不放松已有源/state/宿主校验、不新增全项目读取/额外确认/科学宣称。资源/源码打包入口若已有则复用；每Python业务child正向FakeHost/AL专属根/非默认endpoint。无需调用真实AI证明其不再出错，不宣称保证AI零错误。
- [x] AL3 AL完整冻结交总控，与AK统一审最终差异及必要消费者，复用AK四项/双入口编译与PDF有效结果；明确通过后原Terra一次必要发行检查/构建/正式Release/同VSIX安装，总控独立meta与三docs集中结案。不重构建/包后冒烟，不自动重载或重启，不刷新真项目PDF。

总控local/01a212c7-d736-7503-ab7a-9717a426fefb及现任唯一Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8保持；总控支持plan/index随AL成功完整批提交，Terra独占产品/测试/隔离配置/execution/Git，证据D:/latex-writing-checks/review-pdf-insertion-20261201/AL-*。普通Windows/pwsh7/UTF8/Python -B -X utf8，精确stage普通commit/push master:master/fetch核同步clean，远端前移/Hook权限拒绝停止相关动作，不reset/rebase/merge/force/改remote。真实论文/候选/批注/决定/依赖/三稿/P/stage/宿主journal只读，不真稿MCP/默认pipe/用户窗口/实网AI、不删除/清缓存/cleanup或全局skills/config/TeX，不新增性能/改超时退役。先AL1–AL2完整交包，不提前发行，无待用户决定。

## AK阶段：独立插入与相邻候选比较上下文重叠

AK与AL共同最终验收、0.9.80发行安装及独立交付核对已完成，见顶部结案；真实177/178未被代接收或改状态。

AK产品最终审阅通过，冻结a32aac26，当前等待AL注入指引同轮完成后统一发行。审五文件diff、安全slot→实际冲突→上下文分割→完整容器内部边界→逆序包装，原review_units/编号/导航契约保留；复用AK-check7四项真实preview、green5/6精确177/178版本及compare_id的四项编译/导航，进程FakeHost/根/privateendpoint原证明已核，总控抽看render6第9页178 A/B/C与替换分离。真实state已变，快照结果不代表当前真稿PDF已更新，原失败与只读误猜记录保留；不重复有效测试/全页检查或无关UI。

2026-12-01用户在0.9.79更新177审核PDF再次失败：main.tex候选95、96、177、178报“空插入槽与另一审核项的比较范围重叠；已保留原PDF，请核对范围”。这是AI上线后现场回归1，独立AK功能批返修0，不抹去原AI有效验证或本次失败。基线a74be30397b4c4f69af677a882050270ab5a8cce，刚fetch核HEAD==origin/master且clean。只读真实schema3无transaction，95/96为rework、177/178为pending，四项不同block_id，均main.tex；最新.latex-build/review-diff/177-vn7sfbyw/comparison.json停building、尚无编译日志。仅元数据尚不能证明实际范围冲突；需以隔离真实生成链区分源修改范围与扩大比较上下文。现场源与状态随用户操作可变，仅读必要快照，不跑真稿MCP或写真稿/PDF缓存。

- [x] AK1 原Terra在隔离副本实际preview还原四项，保留真实报错及退出。核paragraph_span→blocks→review_units及包装/source map顺序；修空slot与邻项扩大上下文相交被一概拒绝的问题。实际修改不重叠的独立候选应分别呈现，未变源码仅出现一次，不能用合并候选/统一编号/扩大决定范围规避；保留句中必要上下文、完整宏参数/环境以及原差异/选项和导航。源修改真的重叠或结构确实无法安全表示时保留明确错误与旧PDF，不能只删检查后重复或覆盖内容。不扩大为通用TeX框架。
- [x] AK2 实际生成永久回归须混合非空替换与零长插入：slot位于前项或后项扩大上下文内、紧邻边界、同段不同句/完整格式环境与宏参数、多个独立slot及候选顺序变化；断言每编号独立、A/B/C和新增/旧文范围正确、邻项与未改文不重复不丢失，真实修改冲突仍拒绝。用95/96/177/178现场只读快照实际生成及latexmk成功退出，必要页面渲染实看；实际失败时PDF/导航/SyncTeX旧输出保持。每Python业务实际child正向FakeHost/专属根/明确非默认endpoint。复用AI单slot/原六项、AJ翻译与UI及总控宏内句中+独立插入有效证据，只有本修改真实影响部分补验，不重复无关UI/性能/清理/全部功能。外部aux/资源缺失或现场已变如实记录，不用改论文或手改状态绕过。
- [x] AK3 总控冻结后审实际diff/必要消费者和原始证据，仅补未覆盖具体风险；明确通过后原Terra必要发行检查、一次构建、正式Release与同一VSIX安装，预计0.9.80但实际预核冲突；总控独立meta与三docs一次集中结案。未改界面不机械启动VSCode，不包后冒烟，不自动重载或重启，不称真项目PDF已更新。

现任总控local/01a212c7-d736-7503-ab7a-9717a426fefb，唯一Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8。总控支持plan/index随成功完整AK功能批提交；Terra独占产品/测试/隔离编译/PDF/execution/Git，完整AK1–AK2冻结交总控后另派AK3，无待用户选择。证据D:/latex-writing-checks/review-pdf-insertion-20261201/AK-*，保留实际argv/cwd/env/stdout/stderr/真实退出和首败；普通Windows/pwsh7/UTF8/Python -B -X utf8/Git精确stage普通commit/push origin master:master/fetch，远端前移/Hook或权限拒绝停止相关动作，不reset/rebase/merge/force/改remote。真实D:/Overleaf/TMI-DA-Marked-up Copy的论文/state/候选/编号/A/B/C/批注/决定/依赖/三稿/stage/P及全局宿主登记只读；不真稿MCP、默认pipe、实网AI、用户窗口、删除/清缓存/cleanup、全局skills/config/TeX、新性能或改超时退役。

## AJ阶段：不完整翻译可读与当前项顶部决定入口

AI+AJ已统一完成，返修均0；[0.9.79正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.79)并安装同一VSIX。唯一构建源码3dad8f5bb807ede80c74e0c375484d4451776ac3，附注tag对象be2237674fa2f29e5f5b5a9106d87841624b0e33指向该提交且注释双包SHA一致；总控controller-aj-release-meta.py实际核正式API三附件digest与本地SHA、实际manifest和source=vsix/pinned登记0.9.79，exit0。唯一构建/安装、发行MCP两项和工具13项exit0，原首败及Node DEP0169警告保留。复用既有AI/AJ及总控组合证据，不重构建或重跑功能/UI/性能/包后冒烟。真实论文/state/候选/批注/决定/依赖未改，未刷新真实PDF；隔离快照外部aux缺失有??、真稿后续变化的限制保持。未重载或重启，活动宿主加载未知；三docs集中提交同步结案，无在途或待用户决定。

AI+AJ最终审核通过，冻结2a59d58b37219536ace11ce3c45ea1c50792f4d7，HEAD==origin/master且clean，AI/AJ返修0。总控审AJ九文件diff、单条/批量翻译归属及warning→只读展示/禁止批注/重试链、固定顶栏当前项accept A/reject复用与原guard，旧自定义配置未改；复用AJ-check4翻译12项与AJ-node2受影响18项exit0。核AJ-ui2/3真实鼠标/结果/隔离子进程与桌面记录，实看ui-c885b7f3dfb9477882e3c50e2e481017.png已有译文+警告及顶部按钮、ui-41be345411c44ee4ad88ec376dd87570.png问题模式顶栏2/关联卡3，实际接收2而未误操作3。UI后末次纯翻译文本/归属修正由最终翻译测试覆盖，未声称真实翻译服务已调用。总控独占controller-combined-context通过实际preview补宏参数内句中空插入与独立插入同场生成：latexmk exit0、前者有句子上下文不标Addition only、后者独立新增，源码/state不变。首次夹具在begin前取锚点被精确定位拒绝exit1，改读begin后的实际body后exit0，无产品修改；runner覆盖原同名日志后，首次实际工具结果及原因另存first-failure-tool-result.json（非冒充原stderr），原聊天保留完整工具输出。下一步AJ4一次发行安装，不重跑有效功能/UI/性能或包后冒烟；AI快照外部aux缺失及真稿后续变化限制保持。

用户2026-12-01新增并确认范围：不完整翻译也显示已有翻译；顶部增加“接收推荐项”和“拒绝所有项”，仅当前审核项接收推荐方案A或拒绝该项全部候选，不涉及其它编号、当前问题全部项或全批次。随后明确“剩余的也做了，一起验收”，因此AJ完整实现后与AI统一最终验收并一次发行安装，暂不重载或重启。AI功能冻结d58e08bd738b0f236f568bea9cfa0f33f023a4f5已推送fetch一致clean，AI返修0；AJ返修0，无待用户选择。现任唯一Terra local/01a22f9c-226b-7691-9b11-803ad714e3c8 已按caveman实核接替，旧执行角色结束归档；总控仍local/01a212c7-d736-7503-ab7a-9717a426fefb。

- [x] AJ1 一个完整功能批：保留翻译服务实际返回的可用内容，不因公式/引用保护标识不完整、错位或部分分段异常只剩错误；明确“翻译不完整”及具体问题并可重试。能精确归属的内容展示到对应原文/方案/审稿问题，不把无法归属的片段冒认为另一项；无法恢复的公式/引用有清楚缺失标记，不猜补，不把机器占位符当有效内容。保留完整成功译文路径、来源/版本/provider及草稿失效保护；译文仅辅助展示，不改真实源文、候选、批注、决定或依赖，不引入无意义二次服务调用。纯服务失败没有返回内容时仍明确报错。
- [x] AJ2 两审核模式顶部首屏直接可见“接收推荐项”“拒绝所有项”，作用对象为当前精确审核项，提示作用范围。复用既有accept A/reject路径、版本/批次/owner/CAS/宿主事务及脏稿/忙碌/已决定保护，不能新建跨项批量决定或误用其他问题卡/预览选项；推荐缺失明确提示或禁用。现有卡片按钮与工具栏自定义偏好保留，旧工具栏配置不能因新增按钮失效。必要消费者、README与打包入口闭包一次补齐。
- [x] AJ3 Terra定向验证翻译完整/部分/保护标识丢失或错位/空响应/分段归属、切版及草稿失效；客户端实际显示已有中文和警告。顶部当前项A接收与整项拒绝准确，其他项/批注/依赖不变，旧版本/批次/脏稿/事务拒绝边界继续。正常Development专属profile/pipe、私有未切桌面真实鼠标验证两模式长内容首屏按钮可见可点、精确当前项成功/拒绝/保护、未完成译文及警告同时可见，截图逐张实看并记录host/observer/outer真实退出、Default和前中后前台未变。翻译用已披露隔离本地响应，不实网AI。AI有效24项、最终check3两项、green8六项编译及render2复用，不重跑；如新修改影响AI调用链才按影响补验。
- [x] AJ4 AI+AJ最终冻结交包，总控审实际diff/必要消费者和未覆盖组合后明确统一通过，原Terra再必要发行检查、一次构建正式Release与同包安装，预计0.9.79但实际预核。总控仅核交付meta并三docs集中结案；无包后冒烟、自动重载或重启，不声称用户窗口已加载新版或真项目PDF已更新。

证据D:/latex-writing-checks/review-pdf-insertion-20261201/AJ-*；总控支持plan/index随成功AJ功能批提交，Terra维护execution。产品/测试/UI/隔离配置/execution/Git租约完整交Terra，所有业务Python实际child正向FakeHost/AJ专属根/非默认endpoint。真实D:/Overleaf/TMI-DA-Marked-up Copy及P/个人资料/源/state/候选/批注/三稿/决定/依赖/stage/全局宿主登记只读；不真稿MCP、实网AI、默认pipe、用户窗口或全局技能/config/TeX，不删除任何文件对象截图、不清缓存、不新增性能/改超时退役。普通Windows/pwsh7/UTF8/Python -B -X utf8/Git精确stage普通commit/push master:master/fetch；远端前移或权限Hook拒绝停止相关操作，不reset/rebase/merge/force/改remote。先AJ1–AJ3完整冻结交总控，不提前发行。

## AI阶段：审核PDF空插入比较范围与TeX结构

AI功能与AJ共同最终验收、发行安装及交付meta均已完成，见顶部0.9.79结案；不重跑此前有效编译及PDF检查。

AI1–AI2产品审阅已完成，冻结d58e08bd，返修0，最终验收并入AJ后统一结论。总控审5文件实际diff、完整源safe_boundaries/环境验证→独立slot→原review_units→包装链、AI-check2原始24项及最终check3两项exit0、green8真实preview/latexmk exit0与六项shown_ids、进程内FakeHost/根/私有endpoint证明，并抽看render2第22页确认新内容与后续问题独立。句中仍走原上下文；不完整分组明确拒绝而不包错结构。现场只读快照后用户已继续修改，隔离缺外部aux有??；不称真实PDF更新或科学引用验证通过，不重复有效测试或全页检查。原失败记录保留。

2026-12-01用户要求修复0.9.78审核PDF生成器，真实项目D:/Overleaf/TMI-DA-Marked-up Copy全程只读。更新175的回复关联aq/ar/hd/he/hf/hg失败，原日志.latex-build/review-diff/hd-21y4e_6q/；review.log明确doneissue在1033行开始却被1074行codexreviewold结束，latexmk退出12。用户已定位hg空插入，block_id=d39f1073-6380-44b6-8fab-77808f3979f3，现场偏移61787，锚点匹配且无块冲突；最小新增句仍被真实paragraph_span→review_units扩大为4438字符旧文，跨相邻问题和宏参数。执行前只读刷新实际状态和来源，不能把偏移当新写入授权。基线f8b601bc9d9bf1130d06aacca651e165e2444180，已fetch核HEAD==origin/master且clean；普通Windows非托管仓库。AI返修0。

沿既有总控local/01a212c7-d736-7503-ab7a-9717a426fefb及唯一执行Terra local/01a21288-5815-7312-b496-006ade07bede；总控维护plan/index与最终diff/跨模块缺口，Terra独占产品、测试、隔离编译/PDF检查、execution和功能Git。一个完整修复批，不按helper拆提交；本支持增量随成功功能批提交。真实论文/审核状态/候选编号及A/B/C/批注/决定/依赖均保留，不迁移、不合并独立候选、不清缓存或手改真状态；不触用户窗口/默认pipe/MCP/真实AI，不删除文件对象截图，不新增性能测试、改超时或退役，不改全局配置/技能/TeX。暂不重载或重启。

- [x] AI1 Terra在隔离夹具通过实际生成调用链复现：独立零长插入吞入相邻问题、片段从闭合花括号起导致深度错误；以现场只读副本复现六项失败，保留原日志和真实退出。检查paragraph_span、sentences/_unit_spans、review_units及最终包装，区分供分析的上下文与实际修改/显示范围；独立插入只显示新增内容，句中插入保留必要句子上下文，完整格式环境/宏参数及分组边界不能被对照包装切断。复用既有解析，不简单全空插入强制独立段落，不靠扩大至相邻审稿问题或候选合并绕过；结构确实无法安全呈现时明确错误且保留旧PDF，不静默失去变更。
- [x] AI2 Terra补实际preview/生成回归：空槽、句中插入、相邻审稿问题、格式环境、宏参数、多个独立候选以及A/B/C/注释/换行等受影响边界；分别核旧文/新增范围和TeX成对结构。用现场aq/ar/hd/he/hf/hg原候选在隔离副本真实latexmk成功退出、PDF包含六项正确范围且无邻项吞入，必要页面渲染实看；只读源/state/候选依赖前后保持。故意编译失败时已有输出PDF及导航保持；所有失败、argv/cwd/env/stdout/stderr/真实exit保留。每实际Python业务child正向断言FakeHost/专属隔离根/非默认endpoint，真实只读导入也限定根，不连接真稿MCP或host。定向本轮受影响测试，不重复无关功能/性能/清理；无界面布局变化不机械启动VSCode。总控冻租约后审核diff及原证据，只补未覆盖具体缺口。
- [x] AI3 最终审核明确通过后沿原流程由原Terra必要发行检查、一次构建、正式Release及同一VSIX安装；版本实际预核不冲突（预计0.9.79），总控独立交付meta与三docs集中结案。不包后冒烟，不重载或重启，不把隔离PDF生成当真项目已更新。

证据根D:/latex-writing-checks/review-pdf-insertion-20261201，AI-*目录记录。普通pwsh7/显式UTF8/Python -B -X utf8/Git精确stage/commit/push master:master/fetch；远端前移或权限Hook拒绝停止相关操作，不reset/rebase/merge/force/改remote。完整AI1–AI2冻结交总控审核后另派AI3，无待用户选择；根因与实现未知先隔离验证，不以用户复现信息替代实际成功编译。

## AH阶段：外置审核状态与候选迁移读取兼容

AH已完成，返修1；[0.9.78正式发行](https://github.com/zlinkw/texscholar/releases/tag/v0.9.78)并安装同一VSIX。唯一构建源码254e593db0df003717eb74d628bb60b905b0df57，附注tag对象ba9fe6040e2a7b7f80fdd4a616b7dff54c2edd56指向该提交；总控独立核tag注释、正式Release三附件API digest与本地SHA、实际manifest和source=vsix/pinned登记0.9.78均通过，controller-ah-release-meta.py exit0。复用AH-check8及R1-check4有效覆盖，发行MCP两项与工具13项、唯一构建和同包安装exit0；原失败及Node DEP0169警告保留。真实论文、批注、候选、依赖和宿主登记未改，R2-Q2/R4-Q1科研返修未执行；未重载或重启，活动宿主加载未知。plan/index/execution集中提交同步结案，无待用户决定或产品阻断。

AH1–AH2最终审核通过，返修1，冻结ab1b97948ddd4fdacbce5a36afa7cbba78615ef9，HEAD==origin/master且clean。总控审初包9文件和R1实际diff及ai_context/payload/option_effect/历史批注消费者：无proof且已决定的隐式旧依赖仅保留身份/决定和明确不可用说明，先核不可变span及已选方案，不先投影；合法已迁移单方案从原span投影一次，完整proof多方案保持。显式历史、活动、暂留及坏manifest仍拒绝，不合成proof/迁移真稿。复用AH-check8有效17项，R1-check4实际MCP stdio/Server.call两项exit0覆盖accepted_option A/B/C、无效D、同编号返修回读、合法单方案/选B三方案；child正向FakeHost/根/私有endpoint及registrations证明已核。总控accepted依赖红例、R1-check1/2双投影首败保留，纯后端无UI变更不截图，不重复功能组。下一步AH3一次构建正式发行同包安装，暂不重载/重启，不进行真实科研返修。

AH最终审核返修1：初包9d397d9a42ec037fa2ae766a8c9351efdb84f254已同步clean。总控审9文件实际diff及AH-check8定向17项有效证据，发现ai_context在旧依赖分类前调用review.payload；accepted_option存在时payload先调用option_effect，仍触发原缺proof错误。真实只读109/110均accepted_option=A，原测试仅直接设status=accepted遗漏该字段。总控独占隔离controller-ah-accepted-dependency给同一实际MCP场景补accepted_option=A，exit1精确复现上述链，原argv/cwd/env/stdout/stderr保留；FakeHost/根/专属endpoint在实际进程正向断言。交原Terra修分类前读取及相关消费者，只补该缺口与必要保护，未通过不发行，不改真稿/旧proof。

2026-11-26用户明确要求先修插件：read_context报“候选的旧注释没有当前版本的精确迁移资料”，迁移预览又报“需要现有内嵌审核状态”，项目已用外置状态，尚未保存R2-Q2/R4-Q1返修。仅修插件及必要交付，本轮不继续科学返修或同步正文/表注/结论，不修改真实论文、批注、候选、依赖及登记。基线0e212f98dba130045e71423bce80d39b7379f77e，HEAD==origin/master、clean，0.9.77已安装。沿既有总控与唯一Terra角色，AH返修0；验证后原流程发行安装，暂不重载/重启。

已只读核：review_migration.preview明确拒绝sidecar，它是内嵌→外置状态迁移；source_review.option_effect按候选精确迁移资料校验并受全局option_migration_complete影响，两种迁移用途不能混淆。真实state schema3、option_migration_complete=true、manifest12项，无transaction；R2-Q2/R4-Q1相关活跃107/108/112/113/114/115/bg/bh当前版本均有对应proof/manifest版本键，历史accepted/rejected项多无当前proof。尚未运行真实MCP/后端，不据这些元数据宣称唯一根因。需在隔离夹具还原真实读取条件，区分缺失/损坏证明、历史或已处理项、正常新候选及误入迁移入口。

- [x] AH1 原Terra一个完整功能批：在隔离外置项目通过实际read_context消费者复现原错误及迁移预览冲突，确定产生不兼容状态的实际读写链；最小完整修复合法现有状态/精确候选迁移资料及受影响读取、返修与保存调用方。复用已支持的精确proof/manifest/原对象，不全局跳过校验、自动去注释、猜新版本证明或把外置状态退回内嵌。若现有合法资料足够则兼容读取；真实损坏/来源不明明确定位冲突并给适用恢复路径，不能静默丢批注/依赖或返回空候选冒充成功。迁移接口/错误指引须与当前外置状态相符；只有确需显式修复时准备可核预览和原CAS/宿主事务，不自动迁移真稿。补齐必要消费者、源码说明及资源闭包，不新增通用兼容平台/无依据回退。
- [x] AH2 Terra必要定向验证：schema3既有迁移完备/携带映射、合法新候选与历史已处理项、旧批注/previous_feedback/依赖按需读取、当前与历史精确proof及manifest不符/缺失拒绝、跨版本及换行语义；实际MCP read_context读取R2-Q2/R4-Q1形态相关项成功，并在隔离项目保存同编号返修后回读、正文/表注/结论关联及未决/暂留/范围外数据保持，原科学内容不重写。原内嵌迁移合法路径与外置入口行为按受影响消费者回归。复用有效旧证据，不跑全仓/性能/删除cleanup/完整备份；每业务Python实际child正向FakeHost/AH根/显式私有endpoint。若修改可见UI/入口则按silent-ui-screenshot必要真实Development私有未切桌面实点；纯后端兼容不机械截图。总控冻结后审实际diff/必要链及有效证据，仅补影响结论的缺口。
- [x] AH3 总控明确通过后原Terra必要发行检查、一次构建、正式Release及同一VSIX安装；总控独立交付meta并plan/index/execution集中结案，暂不重载/重启，不包后冒烟，不触真实迁移或论文返修。

总控plan/index支持增量随成功完整批提交，随后转Terra产品/测试/UI/隔离配置/execution/Git租约；证据沿D:/latex-writing-checks/review-efficiency-20261122/AH-*保留argv/cwd/env/stdout/stderr/真实exit及首败，唯一execution登记。普通Windows/pwsh7/显式UTF8/Python -B -X utf8、精确stage/commit/push master:master/fetch，远端前移/权限Hook拒绝停止相关动作，不reset/rebase/merge/force/改remote。真实D:/Overleaf/TMI-DA-Marked-up Copy、P/个人资料/state/候选/批注/三稿/依赖/stage及全局host-lifecycle只读；不恢复真实登记或事务、不接收/返修真实项、不触用户窗口/默认pipe/MCP/实网AI、不删除文件对象截图或cleanup、不改全局技能/config/TeX，不新增代理/性能测试或改超时退役。无待用户选择，完整AH1–AH2冻结交包后再派AH3。

## AG阶段：旧批注适配入口可发现

AG已完成，返修0：[0.9.77正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.77)并安装同一VSIX，唯一构建源码88503d18d19934d9e6df5e79418fd2c9c334b40f，build/安装exit0。总控独立核本地/远端附注tag对象9fd00fe48de22ced8703dce4a65d640b579cf2fd、目标及SOURCE-COMMIT/双包摘要；controller-ag-release-meta.py实际读取正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.77，exit0。原记录D:/latex-writing-checks/review-efficiency-20261122/controller-ag-release*及AG-delivery-*，预期404与Node DEP0169警告保留。用户指定的首屏顶部按钮、命令面板搜索及选择具体旧批注准备适配均已在AG-ui12实际键鼠通过并逐张实看截图；未发送真实AI或操作真实稿件/登记，未重复功能/UI或包后冒烟。暂不重载/重启，活动宿主加载未知，三docs集中结案，无在途。

AG1–AG2最终审核通过，返修0，实际冻结ac58e6a3319a8d0fd0cf65295502cc3d12ccdf70，HEAD==origin/master且clean；以实际Git为准，交包消息中不同提交号不作基线。总控审10文件真实diff、顶部/命令贡献及注册、冷打开/同项草稿/导航次序、精确选择与交接链；复用AG-check7十项exit0、AF状态及R1有效覆盖。总控核AG-ui12原始run/host/done、实际键鼠观察器、后端root/FakeHost/专属endpoint证明及附件；当前三份界面实现与被测副本逐一一致。正常Development实际package/main激活，长候选首屏按钮可见可点、命令面板可搜“TeXScholar: 适配旧批注”并选择审核项、勾选一条此前要求生成仅该要求的适配附件，未发送AI；同项命令保持未保存草稿，state/正文保持。host/observer/outer exit0，Default/前中后HWND855866不变。三张ui-dfb09d9b7fa74dd0b6ee0e83b38834dc.png、ui-aae4dfe90e094dbca9ae232b18e42450.png、ui-1e92eb3d302248f68ae53bfc84e08f97.png逐张实看。AG-ui9仅构造HostSession时核根的证明不足由ui12每实际child实核补齐，原失败/限制保留。下一步AG3一次构建正式发行同包安装，暂不重载/重启，不重复功能/UI组。

2026-11-26用户在146长表格审核页截图报告“还是没按钮，也没有对应的命令”。基线1d718df494c29e14d56d09e081b6d0f620e9af49，HEAD==origin/master、clean，0.9.76已安装。只读核源码：AF单条按钮仅在长原文/方案下方的批注区且按状态显示，package没有适配独立命令，用户在顶部找不到。最新Code日志20261126T113428含0.9.76 chktex_filter路径及扩展激活，不能未经核实归咎未重载；不操作用户窗口补证。沿既有总控与唯一Terra角色，AG返修0，验证后发布同包安装，暂不重载/重启。

- [x] AG1 原Terra一个完整功能批：审核页顶部直接可见“适配旧批注”入口，段落/问题模式均可发现，长表格或候选不需滚到底；注册同名可搜索的命令面板命令，可沿现有常用侧栏复用。入口打开明确的批注选择/适配管理界面，保留当前内容状态、原要求、适配结果待审与单条入口；没有需要适配的要求时给明确结果而不是无反应。顶部从当前精确审核项进入；命令从实际项目及审核状态选择，不能误绑当前非论文编辑器、另一仓库/owner/批次或隐式交接全部。复用原精确选择与按现稿提示链，只有用户明确选中并确认准备时加入Codex输入区，不自动发送AI、接收、关闭或改登记。AF原底部入口、已关联状态和内部来源/草稿/写入保护保留，补必要说明及调用方，不新增重复批注状态或恢复机制。
- [x] AG2 Terra先复现长内容首屏无入口/命令缺失，再集中定向核顶部与命令声明/真实注册路由、已有页和冷打开、当前项目选择、无旧要求提示、取消/范围与版本批次变化保护；复用AF状态语义与R1有效证据，不重跑同组。正常Development专属profile/pipe、私有未切桌面实际鼠标验证长内容顶部点击和命令面板键盘搜索选择，核精确批注选择及附件准备，源码/state/草稿保持；截图实看，Default及前中后前台不变，真实host/observer/outer退出保留。命令验证须来自实际贡献声明和真实注册链，不能只在最小夹具另造命令后宣称产品可搜索。总控冻结后审真实diff/调用链和有效证据，只补影响结论的缺口。
- [x] AG3 总控明确通过后原Terra必要发行检查、一次构建、正式Release及同一VSIX安装；总控独立交付meta并三docs集中结案，不包后冒烟，暂不重载/重启。

总控维护plan/index，先支持增量后交Terra产品/测试/UI/隔离配置/execution/Git租约，支持docs随成功完整批提交；普通精确stage/commit/push master:master/fetch，远端前移或权限/Hook拒绝停止相关动作，不reset/rebase/merge/force/改remote。证据D:/latex-writing-checks/review-efficiency-20261122/AG-*，argv/cwd/env/stdout/stderr/真实exit和首败保留。Python业务每实际child正向FakeHost/AG根/非默认endpoint；真实协议测试child明确专属pipe及根。不新增性能或改超时/退役，不含删除cleanup/完整备份组，不重复AF功能/UI。实际AI添加/翻译/备份用隔离桩须说明，不冒称AI已执行。

真实D:/Overleaf/TMI-DA-Marked-up Copy及P/个人资料/state/候选/批注/三稿/stage、全局host-lifecycle只读；不恢复真实登记、不操作146/147、不触用户窗口/默认pipe/MCP、不外发AI、不删除文件对象截图或cleanup、不改全局技能/config/TeX，不新增代理。普通Windows/pwsh7/UTF8/Python -B -X utf8，无待用户选择。先完整AG1–AG2交总控，不提前发行。

## AF阶段：旧批注适配状态与界面直接入口

AF已完成，返修1：[0.9.76正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.76)并安装同一VSIX，唯一构建源码33ded3f15048c5ed4688660029f53bf5f7da611d，build/安装exit0。总控独立核本地/远端附注tag对象b7f368c44ccbeb085c35bbac10ac22fb7bc50859、目标及SOURCE-COMMIT/双包摘要；controller-af-release-meta.py实际读正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.76，exit0。原记录在D:/latex-writing-checks/review-efficiency-20261122/controller-af-release*与AF-delivery-*，发行资格夹具首败及修正、Node DEP0169警告保留。复用有效功能/界面验证，未重复构建/安装/包后冒烟。未操作真实登记/论文/批注，不自动发送AI或接收/关闭要求；暂不重载/重启，活动宿主加载未知。三docs集中结案，无在途。

AF1–AF2最终审核通过，返修1，冻结6970c9569bd66ce918d0606fc130b947aa6ef732，HEAD==origin/master且clean。总控审初包11文件及R1完整diff、来源/映射/精确交接和刷新调用链，无新增依赖或自动写入。复用AF定向检查与正常Development AF-ui5实点，逐张实看ui-57d764eecd3a4556a163f29397e1f17d.png、ui-4cb8b2d9b71e4e6397d5467a3d496a0e.png；宿主/观察器/外层exit0，Default及前中后HWND4130936不变，隔离源码/state保持，Codex添加/翻译/备份为声明的桩，不代表真实AI执行。

R1保留原来源陈旧及旧选区关联限制，按当前已保存候选与当前源验证新fulfillment。总控核AF-R1-check3真实后端/客户端数据及child隔离证明、check4最终客户端/两项工作台记录：原文选区变化并同步、旧标记保留、当前及previous-only有效新映射显示待审核和部分处理说明，候选再变/源冲突/再次同步失效，正文草稿不显示旧说明，均exit0。原AF-check5夹具无内容变化失败、R1重叠变更首败及旧客户端红例保留，不改签，不重复有效UI组。无产品阻断，下一步原Terra执行AF3一次构建正式发布同包安装，暂不重载/重启。下文返修说明为已解决的历史事实。

AF最终审核返修1：初包f50b9e62b5c4b66276d538db1ee1e3f9ad113bbf已推送且clean。总控读实际diff及AF-ui5原始结果、观察器实点链和两张截图，单条交接/两模式及现有映射展示有效；但源码显示mark_original_stale会持久保留原批注source_stale，validFulfillments无条件据此丢弃当前候选中的新映射，导致真实原文变化后重新适配成功仍无法显示待审核。原来源陈旧与当前返修映射有效性需分开；保留旧来源标记和关联限制，按当前已保存候选/当前源/有效映射判定新结果，再变化仍失效。交原Terra定向补完整路径及必要消费者，不重复既有UI组或发行，修复后再交最终审核。

2026-11-26用户提出旧批注在界面自动显示适配新版本的登记状态，并明确“那你改吧”。基线2208b6dd207b851414fcaa6a0140fb59dc867dc4，HEAD==origin/master、clean，0.9.75已发布安装。沿已授权两角色及发行流程：总控local/01a212c7-d736-7503-ab7a-9717a426fefb维护计划/索引与最终审核；唯一Terra local/01a21288-5815-7312-b496-006ade07bede连续实现、小验收及获签后的发行安装。AF返修0，不新建角色，不重载或重启。

目标是让用户在批注所在界面直接理解和处理旧要求，不必管理版本号或先进入多步管理列表。能据当前内容可靠关联的显示关联状态；需要语义适配的显示“需要重新适配”及“按现稿适配”入口；当前候选确有针对该要求的有效适配说明与定位时显示“适配结果待审核”。自动呈现状态不等于自动调用AI、接收正文或关闭批注。只准备所选单条要求的现稿适配上下文供用户发送；不把加入输入区当作已适配，不改旧来源版本冒充完成。

- [x] AF1 原Terra一个完整功能批，复用已有批注、source_match/source_stale、候选fulfillment及精确交接链，实现当前/旧批注的明确适配状态和单条直接入口，兼顾段落/问题两种工作台与已有批注管理显示的一致语义。可靠关联必须有当前范围或有效映射依据，不凭版本不同一概失效，也不凭同文片段猜配重复位置；无法可靠对应仍保留要求，准备按现稿重新理解的提示。已保存候选的映射须对应精确request id/version/text、当前方案和范围，源已变或映射失效不能继续显示已适配。保留原批注文本/用途/暂留/历史，内部version/session/owner/CAS、草稿及原写入保护；不增加平行持久状态或全篇重扫/上下文快照。补齐刷新/切项/批次变化、必要调用方及文档。
- [x] AF2 Terra集中定向验证有效关联、需适配、有效结果待审、源/候选再次变化后的状态刷新；重复文字/无法定位、旧选区、此前批注及当前批注、翻译或问题来源按实际支持路径正确处理。单条入口仅交接本条和所需当前内容，交接中批次/候选/要求变化拒绝，范围外批注与正文/草稿不变；暂留及非普通返修用途保持原约束。按silent-ui-screenshot在正常Development专属profile/pipe、私有未切桌面，实际鼠标验证旧批注状态、直接入口及有效结果待审显示，截图实看并记录真实退出和前台保护。AI添加上下文可用声明的隔离桩，不外发、不冒称真实AI完成。总控冻结后审真实diff、消费者和有效证据，只补影响结论的未覆盖组合。
- [x] AF3 总控明确通过后另派原Terra必要发行检查、一次构建、正式Release及同VSIX安装；总控独立核交付meta并三docs集中结案，不重复功能组或包后冒烟，暂不重载/重启。

总控先写plan/index支持增量，随后交产品/测试/UI/隔离配置/execution/Git租约给原Terra，支持docs随成功功能批精确普通commit/push/fetch；不为元数据微提交。证据沿D:/latex-writing-checks/review-efficiency-20261122/AF-*，保留完整argv/cwd/env/stdout/stderr/exit和首败。业务Python每实际子进程正向断言FakeHostSession及AF隔离根/有效endpoint；真实协议测试须显式非默认pipe并在child断言根及端点，LOCAL_LATEX_PIPE不是隔离证明。不新增性能测试，不机械运行含旧性能、删除cleanup或完整备份清理的全套，不改超时或既有退役。

真实D:/Overleaf/TMI-DA-Marked-up Copy/P/个人资料/state/候选/批注/三稿/stage及全局host-lifecycle只读保护；不恢复真实登记、不处理真实146/147、不自动迁移真稿、不外发AI、不触用户窗口/默认pipe/MCP、不删除文件/对象/截图、不cleanup、不改全局技能/config/TeX。pwsh7/显式UTF8/Python -B -X utf8；普通Windows仓库，远端前移/权限Hook拒绝停止相关动作，不reset/rebase/merge/force/改remote。AF1–AF2完整冻结交包后才由总控审核派AF3，无待用户选择。

## AE阶段：恢复入口可见与旧批注按现稿适配

AE已完成，返修0：[0.9.75正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.75)并安装同一VSIX，唯一构建源码3503fdd2d822aae3f8c83df55ab9498beabaafe5，build/安装exit0。总控独立核本地/远端附注tag对象72cd154dd307a2d1cfc8b91694e216fba1d173a0、构建目标及SOURCE-COMMIT/双包摘要；controller-ae-release-meta.py实际读正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.75，exit0。原始API/argv/cwd/退出/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ae-release*，原发行安装记录AE-delivery-*，Node DEP0169警告保留。未重复构建/功能组/包后冒烟，未操作真实登记、稿件或批注；未重载/重启，活动宿主加载未知。用户方便时重载目标窗口后可直接搜索恢复命令，旧true仍需首次核对；旧批注交接只准备按现稿适配的提示，不代表AI已实际执行或作者已接收。三份支持记录集中结案，无在途。

2026-11-26用户截图显示命令面板搜不到恢复功能，并提出批注无需让用户携带版本号，正文更新后提供提示词由AI重新适配。基线014d5c396f70b4b2396e08fa4bbbd564a469e78b，HEAD==origin/master、clean，0.9.74已发布安装。总控local/01a212c7-d736-7503-ab7a-9717a426fefb维护计划/索引及最终审核；唯一Terra local/01a21288-5815-7312-b496-006ade07bede实现与小验收，AE返修0。沿原已授权流程验证通过后发布安装，暂不重载/重启。

已核仓库与实际0.9.74安装package：localLatex.resolveReviewHost标题“核对并恢复审核宿主登记”、category“ LaTeX 审核”，commandPalette.when=false，故用户搜不到；已有编辑器右键原文审核与批注→审核高级操作入口。此前总控错误指引用户从命令面板搜索，已向用户更正。真实host-lifecycle仍该项目旧true，未操作登记或真实稿件。宿主资格检查与批注版本检查互相独立，不得把所贴宿主报错误归因于批注版本或为消错误删保护。

采用用户不必管理版本的流程：批注意见可持续用于后续返修，交接旧批注时提供明确提示，让AI按当前保存正文/当前候选重新理解与精确定位。内部来源版本用于解释旧选区和防错覆盖，保留身份/session/version/source CAS、作者接收与正文冲突检查，不删除schema或改写旧批注版本来冒充已适配。适配只重新形成待审候选，不自动接受、关闭批注或覆盖现稿；需要语义判断且不能唯一定位时保留要求，说明具体冲突。

- [x] AE1 原Terra一个完整功能批：让现有恢复命令可在命令面板发现，保留右键与原确认语义；复用已有注册命令，不增加与当前缺口无关的管理平台。批注常用显示/选择不默认堆哈希版本号，改用可理解的当前/此前内容状态，必要原始来源身份留内部。沿既有明确选中批注→Codex交接入口，在当前内容已变化时准备按现稿适配的提示词，强调先按需读取现稿/当前审核状态与相关稳定块、保留原意见、旧选区不得直接套新偏移、同ID返修及原范围/接受约束；不得默认载入全论文/全部批注或自动发送AI。补齐必要调用方/说明与收包资源，不另造重复上下文快照或缓存。
- [x] AE2 Terra定向验证恢复入口实际声明/注册与现有确认保护、跨版本批注明确选中后交接的提示与精确身份、当前批注正常路径、交接期间版本/批次变化拒绝、范围外批注/草稿保持；不放松原写入保护。按silent-ui-screenshot在正常Development专属profile/pipe、私有未切桌面实搜命令并核可见入口，以及旧批注交接/提示呈现；不确认真实恢复、不启动真实AI，观察器不能用API调用冒充鼠标/键盘入口。总控冻结后审diff和有效证据，仅补影响结论的未覆盖组合。
- [x] AE3 总控明确通过后原Terra按既有流程必要发行检查、一次构建、正式Release及同VSIX安装；总控独立核交付meta并三docs集中结案，不包后冒烟、不重载/重启。

总控先写plan/index支持增量，随后将产品/测试/UI/隔离配置/execution/Git租约交原Terra，支持docs随成功完整功能批精确普通commit/push/fetch；不另起微提交。证据D:/latex-writing-checks/review-efficiency-20261122/AE-*保留完整argv/cwd/env/stdout/stderr/exit及首败，复用有效已有验证，不机械重跑AD/性能/全套或含删除cleanup的用例，不改超时/退役。Python业务夹具每实际子进程正向核FakeHost/AE根；专门真实协议测试仅显式非默认pipe且child正向核根和端点。UI专属环境、Default/前中后前台不变、截图实看保留。

真实D:/Overleaf/TMI-DA-Marked-up Copy/P/个人资料/state/候选/批注/三稿/stage及全局host-lifecycle只读保护；不恢复真实登记、不接收146/147、不外发AI、不触用户窗口/默认pipe/MCP、不删除对象/文件/截图或cleanup、不改全局技能/config/TeX。普通Windows仓库，pwsh7/UTF8/Python -B -X utf8；远端前移/权限Hook拒绝停止相关动作，不reset/rebase/merge/force/改remote，不新增代理。无待用户选择，先完整AE1–AE2冻结交总控，不提前发行。

AE1–AE2最终审核通过，冻结5587cf80a369ef61f3ab3819fc014fd28caf5769，HEAD==origin/master且clean，返修0。总控审9文件真实diff及恢复命令原注册/确认、批注显示与交接链，内部来源身份/旧偏移/最新session-version-state检查保持，未新增依赖或绕过写入保护。复用AE-check1/2/4定向通过，AE-check3漏隔离根初始化失败exit1与补验保留，不重跑已有效组。

总控读AE-ui3/5原run/host/done及实际观察器键鼠链、交接附件：ui3真实命令面板搜索并Enter到原作者确认且Escape取消，搜索/弹窗两张截图ui-a32bdac2162946169c73e48484c67b07.png、ui-9abc044413fe4212b537b696ae2fe1db.png已实看；随后隐藏菜单夹具失败导致该次观察器/外层exit1，不能称ui3整体通过，ui1/2/4失败亦保留。ui5展开更多、选择一条此前内容批注并交接，列表及附件两图ui-f83f176c497d482895f46b5ed1b2fce6.png、ui-a136d8ad2dde47c6aec107dff005c464.png逐张实看；宿主/观察器/外层exit0，源码/state前后字节相同，Default/前中后HWND2100482不变。附件只含所选旧要求，保留来源身份、现稿重定位/不套偏移/冲突说明指引；Codex添加上下文/版本检查为隔离桩，测试profile包版本0.9.62不代表实际安装版本，未发送真实AI或确认真实恢复。无新增产品阻断，不做重复界面组合，下一步原Terra执行AE3一次构建正式发布安装，暂不重载/重启。

## AD阶段：单窗口重启后自动恢复旧宿主登记

AD已完成，返修1：[0.9.74正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.74)并安装同一VSIX，唯一构建源码fbaf318bc6d576632fec7c1d850e2bc0c64215f2，build/安装exit0。总控独立核本地/远端附注tag对象ccb1717f00a0f1cd0c6ba61549bc791023fc78df、构建目标及SOURCE-COMMIT/双包摘要；controller-ad-release-meta.py实际读正式Release API，三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.74，exit0。原始API/argv/cwd/退出/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ad-release*，实际发行安装日志AD-delivery-*；Node DEP0169警告保留。未重复构建/功能组/包后冒烟；未恢复或修改真实旧登记、未接收146/147、不重载/重启，活动宿主加载未知。旧true仍需首次执行原“核对并恢复审核宿主登记”，建立新身份后才适用自动恢复；真实多宿主/不明连接/未完成事务保护保留。三份支持记录集中结案，无在途。

2026-11-26用户明确要求自动识别并恢复旧宿主登记，避免只有一个窗口却每次重启都需手动恢复。基线0eaf845792e4d35b1b654ff5161b96fdb8851638，HEAD==origin/master、clean，0.9.73已发布安装。总控local/01a212c7-d736-7503-ab7a-9717a426fefb维护计划/索引及最终审核，唯一Terra local/01a21288-5815-7312-b496-006ade07bede实现与小验收，AD返修1。沿已授权原流程验证通过后发布安装，不自动重载/重启用户窗口或MCP。

真实只读证据：用户贴出“审核宿主事务失败；请核对是否存在待恢复意图：宿主资格已失效或存在多个宿主；未提交正文”，并确认只开一个窗口。真实state当前无transaction、146/147仍rework；本机C:/Users/ZLK/AppData/Local/TeXScholar/host-lifecycle.json仅该项目true、mtime2026-11-25T13:09:19Z，当前Code日志20261126T093813。未连接默认pipe、未恢复登记或真实接收。持久标记不能单独证明当前实时成员数；不得把“失效或多宿主”合并错误当成多个窗口的确证。源码registry将persisted[root]直接变为uncertain，断线亦置uncertain，只有resolve-stale人工清除；bridge已有人工确认入口，main deactivate会close，但异常退出/更新可留下登记。应实证重启路径及必要边界，不能仅删除登记、绕过校验或假定PID消失即安全。

- [x] AD1 原Terra一个完整功能批：在专属pipe/journal/隔离论文以真实进程生命周期复现单宿主正常重启与非正常旧登记阻断，设计最小自动识别恢复，使可确认只剩当前有效宿主、旧生命周期已结束时无需手动操作恢复登记并可继续精确接收。复用现有registry/bridge/事务契约，不引入无依据超时、重试轮询、TTL或通用恢复平台；必要身份机制须对应已证缺口。保留旧人工入口，不自动接受任何候选/回放未完成事务，不清理真实登记或稿件。
- [x] AD2 Terra必要定向回归与正常Development私有未切桌面验证：隔离重启/旧登记后自动恢复、实际鼠标接收所选版本；真实同时多宿主、另一有效宿主仍在线/迟到登记、资格generation变化、未登记连接、未完成事务/损坏记录保持必要阻断或显式恢复路径，不丢正文/草稿/意图。按当前契约覆盖受影响原生及已有旧格式消费者，不猜角色文件。已有安全用例如确需改变预期须说明用户新语义及等价边界覆盖，不自动退役/放宽其他断言或超时。总控冻结后审实际diff/消费者/证据，只补未覆盖且影响结论的组合，不重复同组。
- [x] AD3 总控明确通过后另派原Terra预核下一无冲突版本、必要发行检查、一次构建、正式Release及同VSIX安装；总控只核交付元数据并三docs集中结案，不包后冒烟，不重载/重启。

总控plan/index支持增量先写，随后移交产品/测试/UI/隔离配置/execution/Git租约给原Terra，支持docs随完整成功功能批精确普通commit/push/fetch，不为元数据另起微提交。检查每个实际Python子进程正向断言FakeHostSession及AD隔离根/正确endpoint；禁止默认pipe/MCP探测，不用LOCAL_LATEX_PIPE冒充隔离。UI按silent-ui-screenshot正常Development专属profile/pipe、CreateDesktopW私有未切桌面，核Default/前中后前台不变、截图逐张实看。证据D:/latex-writing-checks/review-efficiency-20261122/AD-*，完整argv/cwd/env/stdout/stderr/exit及首败；不机械重跑AC/全套/性能或含删除cleanup的测试。

真实论文D:/Overleaf/TMI-DA-Marked-up Copy、P/个人资料/state/候选/批注/三稿/stage及真实全局host-lifecycle登记仅只读保护；不实际接收146/147、不恢复或修改真实登记/事务、不外网AI、不操作用户窗口、不删除文件/对象/截图、不cleanup、不改全局配置/技能/TeX。程序必要登记原子替换及锁生命周期按既有安全契约审查，不扩清理。pwsh7、UTF8、Python -B -X utf8；普通Windows仓库，远端前移/权限Hook拒绝停止相关动作，不reset/rebase/merge/force/改remote，不新建代理。完成AD1–AD2全部条件才冻结交总控，未通过不发行；无待用户决定。

AD1–AD2最终审核通过，冻结1655dad469b291355e94746d53454ac6b2fac8d9，HEAD==origin/master且clean，返修1。总控审初包8文件及R1完整diff、运行资源和真实协议调用链；寿命由PID与进程持有端口共同保守判断，publish/persist/join顺序及pending/generation保护保留，旧true仅首次人工核对后迁移。业务FakeHost子进程须正向断言；专门协议集成保留真实HostSession并在实际child核AD隔离root和显式非默认pipe，不能用FakeHost替代其覆盖。

总控controller-ad-reserve-recovery真实专属pipe组合首败exit1：多宿主下合法reserve拒绝关闭被误记unknown，第二宿主结束后仍阻断。R1限定单条完整有效且未获写权的已识别请求、已发布寿命身份的连接分类，真正未知/损坏/半帧仍阻断。AD-R1-check4十项exit0含真实Python reserve拒绝、源码/state保持、冲突解除后真实HostSession完整事务、发布未join寿命结束恢复、存活旧宿主及unknown/generation/finalize保护；复用原局部与AD-transaction1/资源闭包，不重复原红例或全组。AD-check2的19过1夹具失败及AD-check4定向补验、dev4意外纳入未做child断言和dev6补验均保留。

总控核AD-ui3-seed及AD-ui3两次正常Development私有未切桌面原run/host/done、专属共用journal及Python委托真实专属pipe证明，宿主/观察器/外层均exit0，Default与前中后HWND6424344一致；逐张实看ui-e427c19e9707452fa419f626d348233b.png、ui-d2eae2c20a9d4244999a1f236524434b.png、ui-23527a7298224749908930cb62a3c385.png。旧格式核对迁移后异常连接结束，新Development自动恢复，真实鼠标脏稿拒绝可见、保存后精确版本A接收。R1未改变该有效正常路径，复用UI；macOS未实机测，不操作真实146/147或全局登记。证据根AD-*及controller-ad-reserve-recovery。无未解产品阻断，下一步原Terra执行AD3必要发行检查、一次构建及同包发行安装，仍不自动重载/重启。

## AC阶段：146与147接收无响应

AC已完成，返修0：[0.9.73正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.73)并安装同一VSIX，唯一构建源码f03c5442ef66389be17efa5313f5a53bb7c03df6，build/安装exit0。总控独立核本地/远端附注tag对象61741e5a4f88ec8198d8fc6eeaf4611a082cf9ac及构建目标、SOURCE-COMMIT/双包摘要；controller-ac-release-meta.py实际读正式Release API，三附件digest等于本地文件，manifest及source=vsix/pinned登记0.9.73，exit0。原始API/进程/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ac-release*，原发行安装记录AC-delivery-*，保留Node DEP0169警告。未重复构建/功能组/包后冒烟；未接收或改动真实146/147，现场具体拒绝原因仍未知，已修并验证长卡错误不可见这一可达缺陷。未自动重载/重启，当前活动宿主加载未知；用户方便时自行重载目标窗口后启用新版。三份支持记录集中结案，无在途。

2026-11-26用户报告“146 147两个批注点击接收无反应”。基线8fc2a5604430a0f1fa4afa22f81b8a6c0815bbcc，master==origin/master、clean，0.9.72已安装但活动宿主加载版本未知。总控local/01a212c7-d736-7503-ab7a-9717a426fefb维护计划/索引及最终审核；唯一Terra local/01a21288-5815-7312-b496-006ade07bede连续复现、实现、小验收，AC返修0，不新增角色。

只读现场：真实state session e74dbc117a5f4cf4991bfb17187ca9c9，146/147均rework、无待提交事务；146最新版本81218ab73af0d899391cf20bf053a6102f0cff79b0f6f716ea968bb4649201af、generation3，147最新bb20a18b7de37e5083dc243eb6e7b54b5c4e3051d1d42e50b31b399215d82570、generation2。Code日志20261125T224400/window1/exthost/output_logging_20261125T224403/6-TeXScholar 接收与备份.log第21/28/32/36/40行有匹配显示id/version的webview_request，所读40行未见decide；该trace未含消息type，不能据此确定后端原因或宣称接收已完成。源码当前可达检查包括工作台dirty/noteDirty、inline currentFromRecords/cleanBuffers、状态/源码一致性及正文定位；需区分真实拒绝、请求未入写入与提示不可见，不能先放松保护。

- [x] AC1 原Terra在隔离数据及真实客户端/宿主seam建立同症状确定性复现，区分接收前检查、消息/卡片路由及反馈呈现；保留首败和可证伪根因，完成最小完整修复与受影响调用方。合法点击最终接收所选精确版本并反馈；未保存正文/候选/批注、旧版本或真实冲突明确提示并保留内容，不自动保存、接收或猜配146/147。仅按需读取真稿相关元数据/对应块，禁止对真实146/147执行接收、重试或任何写入。
- [x] AC2 Terra集中必要定向回归及真实隔离UI实点，覆盖实际复现路径的成功和当前拒绝原因可见性；按silent-ui-screenshot使用正常Development专属profile/pipe、私有未切桌面，实看截图并核Default/前台不变。测试每个实际Python子进程先正向断言FakeHostSession及隔离根/有效endpoint，不能把LOCAL_LATEX_PIPE当隔离证明；不无选择运行含旧性能/删除/cleanup的整组套件，不新增或改性能测试。总控冻结后审核真实diff/证据，仅补具体未覆盖且影响结论的组合，不重复相同验证。
- [x] AC3 总控明确通过后另派原Terra按既有授权预核下一无冲突版本、必要发行检查、一次构建、正式Release和同VSIX安装；总控核交付元数据并集中结案，不自动重载/重启，不包后冒烟。

总控先集中写本plan/index支持增量，随后通过受支持消息移交产品/测试/UI/隔离配置/execution/Git租约，停止重叠写测；支持docs随成功完整功能批精确提交推送。沿既有权限保护真实论文D:/Overleaf/TMI-DA-Marked-up Copy、个人资料、state/候选/批注/三稿及范围外stage；不操作用户窗口、默认pipe/MCP、不外发AI、不改全局配置/技能/TeX，不删除文件/对象/截图、不cleanup。普通精确Git，远端前移/权限或Hook拒绝停止相关动作，不reset/rebase/merge/force/改remote。pwsh7、显式UTF8、Python -B -X utf8；完整argv/cwd/env/stdout/stderr/exit与失败记在既有execution及D:/latex-writing-checks/review-efficiency-20261122/AC-*。无待用户决定；修复完整交包后总控审核，未通过不发行。

AC当前阻断：长候选被接收保护拒绝时，原错误附加在卡片末尾、落在视口外；AC-client-probe9真实Chromium/工作台消息链复现top4574、exit1，候选修复将消息放在当前可见操作旁，否则回顶部sticky状态区。AC-client-green1同场景top379、exit0，问题卡路径green2亦返回错误；AC-check1局部与check2未保存正文拒绝/保存后精确id/version/B通过。真实146/147方案长度约6000字符，具备长卡条件，但日志不足以认定现场具体拒绝原因。总控已审3源码/测试diff及关键调用链、读原始红绿日志并实看green3截图；仅界面反馈位置改变，未放松接收保护，尚未签AC完成。

正常Development私有桌面red1–4均未host ready，red4明确因vscode-updating互斥等待后拒启动；不能用CLI exit0或headless截图代替规定真实鼠标验收。总控接回租约后只读核CodeSetup进程32332/6052仍存在，无在途；当前6文件dirty未提交，原基线不变。未结束更新、绕过互斥或重载用户窗口。待更新自然完成的实际事件或用户明确调整约束后，续接原Terra补所缺真实UI成功/拒绝路径，再冻结交包审核及原发行流程；不重跑已有效局部组、不新增轮询或监控。

2026-11-26用户明确告知“VSCode 更新已经完成了，继续验证，没问题就按原流程发布安装，暂不重载或重启。”据此恢复原Terra的AC2所缺真实界面检查，复用有效局部覆盖及总控初审；通过后仍先完整冻结交总控最终审核，再另派AC3发行安装。恢复前HEAD及6个dirty文件未变，无在途；只读仍见旧CodeSetup进程，进程存在不单独证明更新互斥仍被占用，以本次正常隔离宿主启动的实际结果判定，不操作或绕过更新进程。总控此支持增量随完整成功批集中提交，移交后停止重叠写测。

本次恢复实际仍阻断：AC-ui-resume1正常启动日志107/112/115行明确vscode-updating被持有，等待31430ms后拒启动；未host ready、未点击/有效截图，观察器/外层exit1，CLI exit0不代表成功。总控回读原日志与run-result，Default及前后HWND526756相同；无在途，全部租约交回总控，6dirty和基线未变，未提交/发行。现需更新锁真实释放后才能补规定UI；不因用户说已完成而改签结果，不重复启动/轮询，不操作更新进程或绕过锁，不重载/重启。

用户随后明确回复“好了”，作为新的更新结束事件恢复同一AC2缺项。复用已有效局部验证及初审，原Terra再次正常启动隔离Development，以真实结果判断更新锁是否释放；不额外轮询，不操作更新进程。通过后完整交总控审核，再按已授权原流程发行安装，仍暂不重载/重启。当前支持记录与6dirty随成功完整批集中提交，租约交还原Terra后总控停止重叠写测。

AC1–AC2最终审核通过，冻结8171f61bd7e36321526fa7c5a5d4f20fa367d69f、HEAD==origin/master且clean，AC返修0。总控核完整6文件diff及必要调用链，客户端只改反馈放置，未改接收guard；复用局部回归及原红绿记录，不重复测试。AC-ui-resume3正常Development真实鼠标点击长卡A，脏正文拒绝提示位于视口内且state/磁盘不变，保存后精确ID1/版本466c42e4…/方案A接收，后端decide及evidence核完整A、无B/C、无关批注不变；宿主/观察器/外层exit0，Default/前中后HWND526756不变、私有桌面已闭。总控读run-result/host-result/done/evidence及dirty/save结果，核观察器真实鼠标事件，逐张实看ui-95ae1953616e43b3b7a058771b2e5264.png拒绝提示及ui-07ddc56af9e3497fad0da0e2b126f330.png成功toast。日志AC-ui-resume3；resume2结果文件尚在写入导致观察器解析失败exit1已修夹具并保留，早期更新锁及red3前台差异不改签。真实146/147具体拒绝原因仍未知、未实操真稿；问题卡路径仅客户端green2覆盖，不宣称完整真实UI组合。无未解产品阻断，下一步原Terra执行AC3必要发行检查、一次构建及同包发布安装；不包后冒烟、不重载或重启。

## AB阶段：保存与后台备份交叠恢复

2026-11-25用户报告后台Git备份经常失败，提示类似后台正在修改。基线0524a584746041c68a0d95aece71a63990a1983e、master==origin/master、开工clean，0.9.71已正式安装。总控local/01a212c7-d736-7503-ab7a-9717a426fefb维护计划/索引和最终审核，唯一Terra local/01a21288-5815-7312-b496-006ade07bede负责复现、修复及局部验证，AB返修0，不新增代理。

只读现场证据：Code日志20261125T193440/window1/exthost/output_logging_20261125T193443/6-TeXScholar Git 备份.log第33、35、40行记录“备份期间源码发生变化：main.tex”，第59行同错误涉及GMAP补充实验Markdown。最新20261125T210917同类日志仅见排队/已保存项目无变化，不能称当前正在失败。真实论文automatic-backup.json的saved_status为idle、saved_done存在；另有旧status记录未归属本地提交/远端推进失败，不得混为同一根因或为消提示绕过其保护。只读未改真稿、ledger或Git。

目标是在自动备份与正常保存/接收/后台写入交叠时，保留待备份意图，在可恢复条件满足后以一致版本继续，避免正常竞态反复终止或遗留失败；不得降低源码一致性、未归属提交/远端历史、暂存区、writer锁及真实错误可见性。先按diagnose用真实隔离Git/宿主/队列复现同一错误，再决定最小修法；不预设重试次数、轮询、超时、吞错或直接跳过校验。检查当前saved_commit、saved_job恢复、事件合并及reviewWriter协作，已有保存发生于hook期间的用例和writer等待用例按有效覆盖复用。

- [x] AB1 原Terra一个完整功能批复现并修复当前可达的源码变化/写入交叠恢复，补齐负责调用方、状态呈现和必要回归。用隔离本地bare仓库及真实Git验证连续保存/接收后最新保存字节最终进入正确提交并推送，工作树新编辑和原index/stage不被覆盖；真实不可恢复冲突仍可见且不误报成功。不要运行含cleanup/完整文件删除的整组backup或finishReview用例，不新增/修改性能测试；新增恢复机制须有本次实际错误和事件依据。
- [x] AB2 总控冻结后审实际diff/调用链和局部证据，仅补未覆盖且影响结论的具体组合。若需审核页状态视觉验收，由Terra按silent-ui-screenshot使用私有未切桌面及专属profile/pipe实测，不操作真实窗口或将API冒充点击。
- [x] AB3 审核通过后按原已授权流程由原Terra预核下一无冲突版本、必要发行检查、一次构建、正式Release和同一VSIX安装；总控仅核交付元数据并集中结案，不自动重载/重启，不包后冒烟。

总控先写plan/index支持增量，随后移交产品/测试/UI/隔离配置/execution/Git租约给原Terra，停止重叠写测，支持docs随成功完整功能批集中普通提交推送核一致。真实论文D:/Overleaf/TMI-DA-Marked-up Copy、个人资料、state/ledger/批注/候选/三稿和范围外stage只读保护，不实际重试/推送真稿，不删除对象/截图/其他文件、不cleanup、不实网AI、不改全局技能/配置/TeX。必要程序自有锁生命周期沿既有安全契约，涉及删除路径的设计/审查按safe-delete-paths，不扩为文件清理。远端前移或真实权限/Hook拒绝停止相应动作，不reset/rebase/merge/force/改remote。pwsh7、UTF8、Python -B -X utf8；证据D:/latex-writing-checks/review-efficiency-20261122/AB-*，保留完整argv/cwd/env/stdout/stderr/exit及首败。

AB最终审核通过，冻结8e1af4cb1cdca2e90de5f3afc193150489c4aae7，返修0。总控审7文件真实diff、SavedSourceChanged仅发生在创建提交前、一次重取的停止边界与原五分钟/保存事件继续机制、metadata链仅释放可恢复错误及所有Git/暂存/锁保护；未改变自有锁释放路径或引入清理。复用AB-check2八项及AB-host-proof1实际子进程隔离证明，AB-check1默认管道尝试被拒与AB-check2七项重复执行均保留，不重签首败。总控独占controller-ab-recovery.py exit0：先正向核FakeHost，在真实隔离bare/自动队列连续两次快照变化可见失败后停止注入，发起后续真实保存，最终保存字节已提交推送、HEAD==origin/master，工作树及范围外.env.local暂存保持。完整argv/cwd/env/stdout/stderr在D:/latex-writing-checks/review-efficiency-20261122/controller-ab-recovery；无真稿/默认管道/删除。只改状态文字、无布局变化，未新增UI操作。AB3正式同包交付和独立元数据核对已完成，结果如下。

AB完成，返修0，[0.9.72正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.72)并同一VSIX安装，唯一构建源码7e15b42feb336a6585630ab0fdc57db4725b81c4，build exit0。总控独立核本地/远端附注tag对象ecc935cdd5c53ad70204dfc46d5d276a8b16129a、target及SOURCE-COMMIT/双包摘要；controller-ab-release-meta.py实际读正式Release API，三附件digest与本地文件一致，manifest及source=vsix/pinned登记0.9.72，exit0。原始API/argv/cwd/exit及结果在D:/latex-writing-checks/review-efficiency-20261122/controller-ab-release*，实际发行安装日志AB-delivery-*。安装exit0伴Node DEP0169警告，未重复构建/功能组/包后冒烟。版本批已将索引中绝对“未操作默认pipe”改为首败曾尝试默认管道被拒，保留实际失败。未操作真实论文或执行真实备份/重试、删除或重载/重启；活动宿主加载未知，用户自行重载目标VSCode窗口后启用。本修复仅处理提交前源码变化，持续写入/真实历史、远端、Hook等冲突仍可见并按原规则处理。三份支持记录集中结案，无在途。

## AA阶段：左侧活动栏快捷入口

2026-11-25用户在Z执行期间明确要求在VSCode最左侧活动栏增加图标，方便快捷打开和管理常用功能。保留Z旧批注直接点击修复，先完成Z返修再执行本后续功能批，最终一起发布安装一次，不自动重载或重启。总控和唯一Terra沿用Z现任，AA返修0。当前09b01b80c526bd5f4f200b3c8b005f4d7fdf6fde为Z首次交包基线，HEAD==origin/master、clean，未发行安装；Z最终审核发现的R1详见下节，不当作已通过。

实现采用新增TeXScholar活动栏容器及轻量原生常用功能列表，复用实际注册命令和已有图标资源，不移动或删除底部论文评论、不复制审核状态、不覆盖用户视图布局。入口涵盖审核工作台、底部论文评论、批注管理、AI论文助手、当前论文背景、个人论文提示词、检查配置和检查更新；按实际语义清晰分组，只有存在且适用的命令才接入。快捷项仅打开对应原功能，保留项目选择、信任、脏稿及原有授权边界；不直接接收候选、自动发送消息或清理。采用VSCode原生拖移/隐藏管理，不新增自定义配置、偏好系统、依赖或管理平台。

- [x] AA1 原Terra一个完整功能批补齐package容器/view声明、现有激活链/命令消费者、最小必要运行资源及收包闭包。新入口在无TeX项目时仍可理解并可访问适用的配置/帮助，论文操作沿原上下文约束说明；不自动打开真稿或猜项目。不为入口文字写镜像测试，在现有合适边界验证实际命令路由、激活与旧panel保留。
- [x] AA2 Terra局部与真实UI：按silent-ui-screenshot在专属profile/pipe及私有未切桌面的正常Development真实点击活动栏图标、快捷项并核最终目标；验证旧底部列表/Z路径仍可用，以及无项目入口的当前适用行为。复用Z有效覆盖，不机械重跑同组；旧性能用例不得再无选择地纳入功能检查，不新增或改性能测试。截图实看，完整日志及失败保留于D:/latex-writing-checks/review-efficiency-20261122/AA-*。
- [x] AA3 总控冻结后审全量相关diff、激活/命令/打包消费者及有效UI和局部证据，仅补具体未覆盖风险。Z与AA均明确通过后，原Terra预核下一无冲突版本、必要发行检查、一次构建、附注tag、正式Release及同一VSIX安装；总控只核交付元数据并集中结案，不自动重载/重启或包后冒烟。

租约、真实论文/用户窗口/默认pipe保护、无删除/无实网AI、UTF8及普通精确Git规则沿Z。总控现在仅修改plan/index支持增量，随后整体移交原Terra，支持docs随下个成功完整批集中提交；不为本计划另起微提交。

Z与AA最终审核通过，冻结27300a520e690288a1516143c88dd0293bd8ce8f，Z返修1、AA返修0。总控审Z-R1与AA共13文件真实diff、最新导航意图/ready队列、原命令实际注册与激活链、activitybar声明、旧panel保留及build/check资源闭包；复用Z-R1-check1五项和AA-check1七项exit0，原controller-z-latest-navigation首败由相同宿主seam回归证明已修，不重复同组。总控实看AA-ui2侧栏及底部目标、AA-ui-empty2空项目提示截图，核两组宿主/观察器/外层exit0及Default/前中后HWND1706472不变。真实UI中无关自动服务用桩，未逐项实操会访问个人资料/外网/AI的快捷项，仅核真实路由；AA-ui-empty观察器首败保留。无新增产品阻断；共同发行安装及总控元数据核验已完成，结果如下。

AA与Z共同完成，[0.9.71正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.71)并同一VSIX安装，构建输入fe682e464f562f5a5a02281243de40fd5bc9489a，scripts/build.py恰一次exit0。总控独立核本地/远端附注tag对象35f96bdfb2da5ea4d13f5c025a756d59b279ef2b、构建目标和注释双包摘要；controller-aa-release-meta.py实际读取Release API，正式非draft/prerelease、三附件digest与同一本地产物一致，manifest及source=vsix/pinned登记0.9.71，exit0。原始API/argv/cwd/exit及结果在D:/latex-writing-checks/review-efficiency-20261122/controller-aa-release*，实际构建/发行/安装日志AA-delivery-*。安装exit0伴Node DEP0169警告；未自动重载/重启，活动宿主加载状态未知，用户自行重载目标VSCode窗口后启用新侧栏与修复。真实论文/批注/资料未改，无删除或包后冒烟；Z返修1、AA返修0，无在途，三份支持记录集中结案。

## Z阶段：底部旧批注直接打开审核页

2026-11-25用户报告从底部“论文评论”列表点击以前剩余批注，提示“审核模式或批次已变化，请重新选择问题”；补充右键进入工作台后底部列表又可正常切换。当前基线32e991577524f7736506c9f8ae7f236ffb3e5906、master跟踪origin/master、开工clean，0.9.70已安装但未重载状态不推断。总控local/01a212c7-d736-7503-ab7a-9717a426fefb维护完整计划/索引及最终审核；复用唯一Terra local/01a21288-5815-7312-b496-006ade07bede连续诊断、实现、局部验证和execution，不新增代理。Z返修0。

目标是底部问题组、审核项及其剩余批注在审核页尚未打开或已关闭后可直接打开正确问题/项，无需先右键进入工作台；已有审核页继续准确定位。必须复现用户错误后再确定根因，优先复用现有openWorkbench/show和定位链，保持repo/owner/session/问题身份/项版本、脏草稿、暂留和批注数据保护，不以去掉过期校验或猜配解决。相关静态入口为inline_review.js的updateList、reviewQuestionDirectory与review_workbench.js的focusQuestion；现有inline_review.test.js问题目录测试先手动打开工作台，可能漏冷打开路径，尚不当作运行复现。

- [x] Z1 一个完整修复批：Terra按diagnose建立实际调用链的失败信号，核冷打开/关闭再开及现有页路径，修复入口初始化与必要调用方；在现有宿主/工作台测试增加真实模式的必要回归，集中运行受影响检查。按silent-ui-screenshot在专属profile/pipe及私有未切桌面的正常Development核底部真实点击与最终定位，复用已有准备，不操作用户窗口。保留首败、完整argv/cwd/env/stdout/stderr/exit及截图，不新加性能组或删除测试。
- [x] Z2 总控冻结后审真实diff、调用链和有效局部/UI证据，仅补会改变交付判断且未覆盖的具体缺口，失败交原Terra返修。真实论文/批注不动，不用右键绕过当作修复通过。
- [x] Z3 通过后沿原已授权流程由原Terra预核下一无冲突版本，必要发行检查、恰一次构建、附注tag/正式Release与同一VSIX安装；总控仅核元数据并集中结案。不自动重载/重启，不重做功能全组或包后冒烟。

总控先写本计划和索引，随后交Terra独占产品/测试/UI/隔离配置/execution/Git租约，停止重叠写测；功能批成功纳入支持docs集中普通commit/push/fetch，远端前移停止，不reset/rebase/merge/force/改remote。真实论文D:/Overleaf/TMI-DA-Marked-up Copy、P/个人资料、原批注/候选/三类草稿/范围外stage、用户窗口及默认pipe/MCP无写权；不迁移真稿、不清理文件/对象/截图、不实网AI、不全局安装或改技能。pwsh7、显式UTF8、Python -B -X utf8。证据沿用D:/latex-writing-checks/review-efficiency-20261122/Z-*；无在途。相关通用技能不引入本次缺陷无关的issue tracker或通用配置初始化，遵循全局最小完整修改。

Z1首次交包09b01b80c526bd5f4f200b3c8b005f4d7fdf6fde，Z-red2真实宿主命令复现原报错，根因是目录要求已有active；冷打开复用openWorkbench并在webview ready后定位。Z-check1相关两套97项、Z-check2定向3项exit0；Z-check1意外运行旧100项刷新性能用例，未新增/修改，不作性能结论，完整事实保留。Z-ui1真实点击底部旧批注直接打开第5项，宿主/观察器/外层exit0、前台HWND1706472保持；总控已看ui-2f8d4790f51840b0a2372fd8431a72de.png并核日志。Z2真实diff审查发现新增pendingQuestion未随后续显式show失效，独占controller-z-latest-navigation.py通过实际hostFixture复现：先冷点R1/1，在ready前显式open R2/2，ready仍投递R1/1定位，exit1。原完整证据controller-z-latest-navigation/{probe.js,run.json,stdout.log,stderr.log}；只动隔离夹具、无真稿/删除。Z返修1，须原Terra保留最新导航意图并补真实回归，不能以移除ready等待或身份校验解决；通过后再做AA并合并一次发行。

## Y阶段：正文单一来源与回复动态摘录

2026-11-25用户先要求只检查并制定方案，随后确认修订方案并明确授权“按这个方案开始修改，完成验证后按原流程发布并安装最新版，暂不重载或重启”。核心行为：回复解释与摘录各自独立；回复中的逐字摘录只保存正文稳定块引用，编译和审核显示时直接从对应正文取得内容，正文改变后无需AI重新复制、逐字核对或作者额外审批摘录。解释文字仍由作者审核，科学论断仍需依据。新授权取代最初“更新摘录候选再审批”的方案，不恢复全量上下文注入。

基线ededb5e0c0be2b20ba4c8dc0dd7e51757754ad44，master==origin/master、开工clean、0.9.69已正式安装；普通本机Windows仓库，不是Pi/Herdr或容器管理。总控local/01a20811-7c1e-7a50-908c-c59a658531a0独占完整计划/索引、最终审核及未重叠组合；唯一现任Terra local/01a21288-5815-7312-b496-006ade07bede负责实现、局部检查、execution和获派交付，预期gpt-6.1-terra/high。旧执行者01a208d4第五次后峰值300415自然触发接替，Y源码未写、无在途并释放租约；新角色自身及总控实核resolved/observed均Terra/high、match/continue，priority仅记录保持，沿原派单接管并在旧turn结束后归档旧聊天。Y返修0。分为下面五个完整功能终点，不按文件/小helper拆测试或提交；每批连续补齐调用方、必要说明与规定检查，再集中普通commit/push/fetch。

已查明：ai_context只自动包含pending/rework的反向依赖，已接收回复可漏出；stale仅在返修和拒绝链触发，save_block_source、sync_block和正文接收未完整覆盖；freshness未在审核卡/目录明确呈现。内存夹具执行实际selected_ids/ai_context，已接收依赖不返回、改为pending则返回；首轮夹具缺assert_ready桩exit1，补齐后exit0，不冒称真实现场复现。真实只读当时有15条已接收回复needs-recheck，不表示15条都错。旧P中的装配说明只有历史来源/旧范围，没有当前可执行摘录关系；question blocks的response_dependencies是修改项ID，不能代替持久正文块引用。begin会重置edits但保留blocks；导出当前先移除MARKER，动态引用必须在此前展开。早期只读检索若干猜测路径不存在及一次PowerShell引号错误均无写入，后按实际review_archive.py/review_pdf.py/source_review.py定位。

现任总控local/01a212c7-d736-7503-ab7a-9717a426fefb负责交付元数据与结案。旧总控01a20811在7次压缩后峰值301878自然触发接替，已停写且无在途；新总控真实resolved/observed均gpt-6.1-sol/high、match/continue，priority仅记录，明确交权并核旧turn结束后已归档旧聊天。唯一Terra不变，Y5已冻结交回全部租约；没有新代理或重复实现/测试/构建/安装。

### 行为与存储契约

工作稿中的回复摘录采用明确的正文文件/块身份及顺序引用，正文内容仍只在原文件维护；不搬正文进碎片库、不把生成缓存或旧候选当第二权威。运行所需最小TeX支持文件/引用信息属于正常论文源码，可随源Git和导出处理，不依赖.codex-review对象、SQLite、AI会话或插件进程。普通latexmk/编辑器编译必须可工作，不要求shell-escape或自动安装全局依赖；优先已有标准TeX/宏包能力，具体负责实现以真实独立编译验证决定，不先造副本缓存冒充单一来源。

正式稿/审核默认展示当前实际已保存正文，未接收候选不混入；作者保存的手改同样是当前源码。预览某一正文方案时，摘录必须读取同一临时预览版本，不能正文B而摘录A。重复引用共享同一来源；每处摘录的颜色/展示配置独立且不回写正文，保持现有作者约定。公式、宏、引文、图表、跨段组合须经真实编译与现有模板验证；避免重复引入label、counter、bib/宏定义等副作用，不声称单一来源自动解决回复解释中的事实、编号及科学含义。来源缺失、重复、路径异常或结构损坏时明确指出引用身份，不能退回旧摘录、猜配或静默输出空白。

关系保存在可随论文源码运行的最小信息及既有稳定块结构中，持久身份不依赖可重置的修改编号；候选精简、恢复和新批次不能丢有效引用。用户修改解释时不扩大到引用槽；正文改动只影响其引用的显示，不修改解释或自动接收其他候选。旧独立复制摘录支持精确来源预览及受保护转换，只有已核定映射才能改为引用；无可判映射保留原文并指出具体位置，不以同问题或相似文段自动绑定。插件升级本身不自动迁移真实论文。

### 批次、租约与验收

- [x] Y1 单源TeX与引用解析：实现工作稿引用及最小支持资源、精确正文块定位、多处/多块组合和错误可见；普通独立编译不依赖审核状态或插件存活，正文仍留原文件。Terra做本批解析/TeX边界与真实最小编译检查，保留公式/引用/颜色和特殊路径的当前必要覆盖，不开展性能组或科学内容改写。
- [x] Y2 受控写入与按需AI：接入现有host/writer/CAS保护，提供AI可用的查询/建立/更新引用及旧复制摘录精确预览转换入口，不新增逐块审批；解释候选与引用槽分离。read_context按实际正文/问题/范围返回受影响引用的简短身份和状态，含已接收回复，细节按需读；批注附件仍只含明确所选request。保留人工编辑、旧批注、候选版本、三类草稿及范围外stage，不把资料读取等同授权。Terra做实际MCP/写入协议及失败保护的小验收。
- [x] Y3 审核显示与预览：段落/问题两模式显示解析后的真实摘录及来源，解释编辑不覆盖引用槽；单项/批量接收、方案切换、后台源编辑及刷新读取同一源版本。正文接收不要求额外批准纯摘录展开，解释仍是独立作者决定。只对概括性陈述等仍需人工/AI理解的关系显示需核对，不把动态逐字摘录继续当待办。Terra在私有未切桌面、独立profile/pipe的正常Development验证真实交互，核Default前台不变；具体截图/失败按silent-ui-screenshot保留。
- [x] Y4 导出及生命周期完整链：投稿副本先从同一源版本展开所有动态引用，再移除插件定位符/不再需要的引用支持；导出普通源码可独立编译，工作稿不变。Git/备份/PDF/恢复/新批次与历史精简的受影响消费者接通，引用无需保留已完成批注或候选对象。Terra验这些负责边界和当前必要回归，禁止运行cleanup apply或删除文件的完整组。完成后一次冻结交包；总控审全部真实diff并仅补未重叠组合：同一隔离论文两个回复引用正文，在候选精简/新批次后换进程脱离profile及插件，实际编译与展开导出仍同源、解释不变，核正式与预览版本边界及必要失败语义，复用Terra局部/UI有效结果。
- [x] Y5 审核通过后正式同包交付：原Terra预核下一版本无冲突，必要版本/MCP/发行与运行资源闭包检查，scripts/build.py恰一次构建，真实构建commit的附注tag及双包摘要、正式Release三个API digest、同一VSIX CLI安装登记。总控仅核交付元数据，执行尾与plan/index集中结案；不新增包后冒烟、额外全仓审计或重跑功能全组，不重载或重启任何用户窗口/MCP。

总控先写本计划/索引支持增量，随后整体移交产品/测试/UI/隔离配置/Git租约给原Terra并停止并行写测；每批成功纳入支持docs，不为小检查另起提交循环。Terra完成Y1–Y4后冻结交回全租约，总控最终通过才另派Y5；共享候选检查一个执行者，范围变化/真实首败/未知保留，必要返修原Terra处理，不新增代理。真实论文D:/Overleaf/TMI-DA-Marked-up Copy、真实P/个人习惯、state/批注/候选/草稿/stage、用户窗口和默认pipe/MCP均无本轮写入租约，授权是插件实现和隔离验证，不顺带迁移真稿；若必须核旧资料，只限必要只读。无全局SKILL/配置改写、外发真稿、文件/目录/截图/对象删除或cleanup执行。pwsh7、显式UTF8、Python -B -X utf8；只用local bare验证Git，普通精确stage/commit/push/fetch，远端前移停止，不reset/rebase/merge/force或改remote。

Y1–Y4总控最终审核通过，冻结1ccfe352621bea0fdac69c3560cd4021d05773b8，返修0。总控审22文件真实diff、TeX直接读取/唯一边界与解释引用槽保护、host资源创建与源/state检查、按需上下文、预览快照、导出先展开后移标记及备份资源链；实看段落/问题两截图。复用Y-final-check1 Python8/JS95、Y4-final1两项及Y1/Y2有效局部覆盖，不重复同组。Y3-ui6外层空桌面枚举exit1保留，不签完整通过；Y3-ui5真实私有桌面全链exit0有效，后台改源/批接的完整UI组合未实操，不冒充全覆盖。总控独占controller-y-combination1.py exit0：隔离FakeHost仅用于准备，真实本地bare提交推送后compact去候选引用、新批次清edits；两个回复同源选择B，独立复制只有main/reply/sty、无profile/审核缓存，另起真实latexmk进程编译并读PDF，两摘录一致且解释不变；手动保存正文后两处同步，导出展开后再次独立编译一致，缺源真实编译非零并显示块ID。17条真实子进程argv/cwd/env说明/stdout/stderr/exit和result在D:/latex-writing-checks/review-efficiency-20261122/controller-y-combination1；源码未改、没有文件删除。总控最初按平铺日志名检索失败，随后确认Y证据是同名目录下run.json/stdout/stderr，不丢原事实。Y5按已授权正式发布安装继续，不重载或重启用户环境。

Y阶段完成，返修0。[0.9.70正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.70)并同包安装，唯一构建输入f4e16532bdf751fffd49529227f0b6044138d331。总控独立核本地/远端附注tag对象c557c335e978a5e8ab1644cf89634975472e6c96及目标、SOURCE-COMMIT/双包摘要；controller-y-release-meta.py实读Release API，三附件digest与本地产物一致，实际manifest及source=vsix/pinned登记为0.9.70，exit0。原始API/进程/结果在D:/latex-writing-checks/review-efficiency-20261122/controller-y-release*，构建/安装完整原日志在Y-delivery-*；安装exit0伴Node DEP0169警告，未隐去。未自动重载/重启，活动宿主加载状态未知；真实旧复制摘录未迁移，需明确来源映射后受保护转换。执行尾、计划和索引集中收尾，无在途；未重构建/重装/包后冒烟、删除或操作真实论文。

## X阶段：固定块预览后自动继续

2026-11-25用户明确要求开始修改：普通已授权写作不应在每次调用prepare_block后再要求作者确认具体边界。基线23b3f67ff0acaf71547f5309c4f071823ce418df、master跟踪origin/master、开工clean，已交付0.9.68。原总控与唯一Terra身份保持；X返修0。此次为一个完整小功能批次，集中完成实现、受影响检查与提交，不沿用旧段落中按文件数或小步骤拆批的要求。

- [x] X1 Terra统一prepare_block工具说明、实际传给AI的写作指南及受影响用户说明：已获授权且位置明确时，AI自行预览、检查合法边界，再用返回block_id和未变源/state版本继续，无需逐块询问；边界不明确时向作者问最小具体位置。建立标记不等于接收候选。保留旧项目迁移、缺失/错位标记修复与重新关联的原确认要求；不新增确认字段、自动重试或定位猜测，不削弱宿主唯一性、writer锁、脏缓冲、精确版本及TeX边界保护。
- [x] X2 Terra核真实MCP工具描述和指南消费者，复用已有prepare_block预览→apply用例，定向验证明确位置无需额外人工确认参数即可走现有受控写入，缺少preview block_id、源/state变化和非法边界仍拒绝；只补当前受影响且尚未有效覆盖的必要检查，不写镜像文案测试、不做UI/性能/完整备份或删除组。总控冻结后审实际diff、描述与指南一致性及必要调用链，复用局部证据，不重跑同场景。
- [x] X3 总控通过后Terra按已有发行安装授权预核下一无冲突版本，必要版本/MCP/发行工具检查，scripts/build.py一次构建，附注tag及正式Release，同一VSIX安装；不重载或重启用户窗口/MCP、不包后冒烟。总控只核交付元数据及完成状态。支持plan/index/execution随实际功能或交付批集中同步，不另造元数据提交循环。

总控先维护本计划与索引增量，随后将全部产品/测试/隔离配置/Git租约给原Terra；Terra实现并冻结交回后总控才审核。真实论文、P/个人资料、候选、批注、草稿、范围外暂存和全局技能均不改，不调用真实默认pipe/MCP，不清理任何文件/对象。当前任务只改插件政策与必要说明；不能借此去掉旧迁移或修复确认。普通精确stage/commit/push/fetch，远端前移停止，不reset/rebase/merge/force或改变remote；保留真实失败/未知/未测和完整原日志。有效现行全局AGENTS优先于历史批次描述。

X1/X2总控最终审核通过，冻结b9ee4b76ba7a140ff78c3c476f590e6548a12ff3，返修0。实际运行改动仅工具描述与指南/README，后端安全逻辑未变；tools/list直接暴露TOOLS描述，MCP规则模块与写作入口读取同一writing-guide.md且构建清单已含。总控审真实diff、原prepare_block及MCP写边界、保留的reassociate/迁移确认，复用X-checks2真实三项exit0及完整stderr，不重复测试或新增UI。缺预览ID、源/state实际变化和非法边界拒绝，合法预览可直接应用；未测实网AI的提示遵循。总控只读检索曾带两个不存在的猜测JS路径报错，随后按实际src/writing.js和mcp_server.py补核；无业务写入或测试失败。X3按原授权继续，交付输入与结果随后记录。

X阶段完成，返修0。[0.9.69正式发布](https://github.com/zlinkw/texscholar/releases/tag/v0.9.69)并同包安装，唯一构建输入65f13c63a01c57ebae66bba5c73e7cdef2c35475。总控核本地/远端附注tag对象130bb46b3f535b142bd626976d8682fa060c0634及构建目标、SOURCE-COMMIT/双包摘要；controller-x-release-meta.py实读Release API、比较三附件digest与本地产物、核实际manifest和source=vsix/pinned登记0.9.69，exit0，完整原始结果在D:/latex-writing-checks/review-efficiency-20261122/controller-x-release*。必要版本/MCP/发行检查均通过，无发行安装失败。未操作真实论文/资料/用户窗口，未自动重载或重启、删除或包后冒烟；未测实网AI提示遵循。用户需重载目标VSCode窗口、重新连接现有MCP服务，才会加载新版说明；安装登记不等于活动宿主已更新。执行尾与本计划/索引集中交付收尾，全租约已交回，无在途。

## 目标与授权

2026-11-24用户要求“自行检查新的问题模式相比原来的段落模式还有什么问题存在，进一步优化”。按原两角色流程连续完成范围内检查、修复、验证及既有同包交付，不只交缺陷清单，不要求用户逐项批准常规修法。问题模式以审稿问题组织正文/回复关联卡，段落模式保留单项深度审核；对照已有操作能否准确完成、必要信息能否取得，合理的明确跳转也可保留，不机械复制全部控件或另建审核平台。

普通Windows D:/GitRepo/texscholar，master跟踪origin/master，初始HEAD均e006a30361c667708b3c5fe3e88ed6d3f7b11ee3、clean，已正式安装0.9.62，当前活动宿主是否重载未知。总控local/01a20811-7c1e-7a50-908c-c59a658531a0维护完整plan/index、审核及独占最终组合；唯一Terra local/01a208d4-2ab9-7a93-9994-56e2c5dfc6c7负责整份检查/实现/小验收/execution/获派交付。新代M返修0；不因新代新增代理或替换未触发caveman的角色。

## 完整对照范围与判断

Terra先在唯一execution中建立下表入口母集，按真实实现/现有测试和必要复现记录每项“正常、合理模式差异、已修缺陷、实际阻塞/未验证”，给出精确入口和证据。只修当前可达缺口，不把每个缺失按钮都认定新功能需求，不扩成全仓审计。

| 范围 | 需对照的操作和数据契约 |
| --- | --- |
| 问题与项导航 | 问题身份id/file/quote，同名问题、无关联项、未绑定项、正文/回复分组、目录搜索/筛选、前后项与返回、当前项与当前问题一致性 |
| 正文与方案阅读 | 原文和ABC、完整/变更片段、合法TeX/公式/颜色、插入删除位置、差异高亮及前后差异定位、两方案对照/展开的可达路径 |
| 审核决策信息 | 推荐/排序与一句取舍、详细依据、事实变化（数字/引用/符号/术语）、范围提示、候选迁移意图、原始审稿问题与问题核对状态 |
| 批注全链 | 原文/候选/问题/中文的精确划词及片段偏移、整项/方案要求、批注输入位置与明确绑定、保存/编辑/取消/定位、旧版本/上一轮/暂留与返修说明、所选/全部交接及失败重试 |
| 编辑与草稿 | 编辑候选/原文可达、预览/保存不接收/保存并接收；三类未保存稿与用途在换模式/换问题/换项/隐藏重开后的保护，源与候选变化的失效提示，不暗保存或覆盖 |
| 单项与批量决定 | 正确方案的预览/接收/拒绝、暂缓与恢复、当前问题/全部已选的范围差别、筛选下隐含选择、跨问题共享项只处理一次、过期/冲突/暂缓/草稿的禁止条件与可见原因 |
| 翻译及异步 | 复用0.9.62已验的自动/手动、单卡/片段/全文、收起、缓存、失败、迟到和批注身份；本代共享渲染/路由变化仅补受影响消费者，不重新实网翻译真稿 |
| 状态、反馈与可用性 | 全局动作在问题模式的真实目标、PDF/源定位及状态/错误可见、忙态与取消、刷新/选择/滚动/键盘焦点、窄窗口及按钮可辨识，配置/资料入口保持 |

总控初步静态线索（未作为运行缺陷签认）：问题卡原文/候选pre没有段落区的data-side/option选区绑定；仅中文新增了跨卡选区协议。问题卡不展示段落区summary/reason/fact_changes/fulfillment内容，批注按钮经questionCard精确切项后转段落，须核是否使用户失去所选范围/问题位置。暂缓项显示标签及禁选，但是否有清楚恢复路径待核；全局差异导航/源定位/预览是否仍围绕隐藏当前项而非用户所见卡待核。renderQuestionMode重建DOM时输入、选区、译文及阅读位置保护需以实际动作判断。原Q翻译正常Development与回归证据可复用，不能把这些线索直接夸成全部已复现。

## 实施边界与保护

优先复用现有questionRows/directory、精确cardAction握手、单份composer、math模型和writer/版本契约，在负责边界接通信息/动作/选择。新增UI只服务已确认的审核缺口，沿现有视觉与设置；不新增通用框架、配置开关、模式或依赖，不改变作者接收/批注/科学问题核对的含义。共享项、方案、源/译文选区须精确绑定session/item/version/question，禁止通过自动换绑、静默降级为整项或放松CAS消除失败。前端可见性不能替代后端写入校验；合理跳转须告知真实目标并保留输入和返回路径。

真实论文D:/Overleaf/TMI-DA-Marked-up Copy及P、全部26原批注/561引用对象/候选/稿件/模板/范围外暂存受保护，本轮不读写其窗口/源/状态或默认pipe；不进行新迁移、真实论文接收/Git/PDF/编译。已知旧桌面MCP0.9.60拒绝只保留上次观察，不探测、不CLI绕过/杀进程/改全局配置，不用其解释未证实问题模式错误。不得自动重载/重启任何用户窗口、MCP或服务。无文件/目录/对象/截图删除或cleanup，旧首败/未知及误触默认pipe拒绝、隔离对象误删事故记录保留不重放。只用本地新隔离项目/私有profile及专属pipe，不外发真实稿件或调用实网AI。

## 连续阶段、验收与交付

- [x] M1 Terra完成上述母集的真实入口对照；对发现的当前缺陷建立最小运行失败信号，按负责模块归并。execution记录全量对照和实际缺陷，不另造平行报告。作者语义/权限的真正不可替代决定才升级，其他常规修法直接连续实施。
- [x] M2 Terra按每批2至3个强相关问题、最多8源码/测试/文档文件完成所有已确认范围内修复，必要测试与文案同批。优先扩现有测试，局部功能/路由与保护小验收由Terra；正常Development UI使用独立profile/专属pipe、CreateDesktopW私有未切桌面，核不在Default及前台/输入桌面，截图TEMP/CodexUiCaptures实看保留。翻译合成供应商，不称实网质量；不新增性能测试/阈值，不自动变更既有测试超时/覆盖。build-test-delivery按变更闭包复用有效Q/N/P证据，未执行不称通过。
- [x] M3 Terra完成整份实施与小验收后一次完整冻结交包并交回租约。总控审真实diff、全部母集结论及原日志/失败，只补未重叠跨模块/跨模式最终组合；任何必修一次交原Terra，不总控实现自签。必要最终组合重点为带草稿和批注的跨卡/跨问题路由、差异/取舍/决定信息与真实目标一致、共享项/批选和历史批注保护；具体以实际缺陷及既有局部覆盖定界，不重跑相同清单。
- [x] M4 最终通过后由原Terra按明确派单做必要版本/MCP/发行检查、唯一构建、正式tag/Release及同VSIX安装；总控只核元数据结案。沿既有用户项目发布安装授权，不在最终批准前build/install/publish，不自动reload/restart或包后冒烟。

总控先独占plan/index文档批，完成普通同步后给Terra整份产品/测试/UI/隔离配置/Git租约；租约期间不并行写计划。成功内聚批精确stage/commit/普通push origin master/fetch核一致，远端前移等停相关动作，不reset/rebase/merge/force/改remote或绕hook。UTF8、pwsh7、Python -B -X utf8；新证据根建议D:/latex-writing-checks/question-mode-parity-20261124，完整argv/cwd/相关环境/stdout/stderr/真实exit及首败保留，复用现有runner。无在途才冻结移交，阶段消息按全局事件协调：整包、必要决定/实质阻断才唤醒，不普通回执/重复等待。总控无独立待办时角色空闲，任务由必要消息续接。

## 总控最终组合与 M-R1

2026-11-24 Terra完整冻结交包，源码4c58acb7、记录3af28a78均普通同步clean，全部产品/测试/UI/隔离配置/Git租约交回；完整8类入口母集与各局部有效证据见execution。总控已审5文件完整diff和受影响调用链，复用M 92/46项、各真实Development局部及Q既有有效覆盖，未重跑相同组。

总控外置M-controller1正常私有Development首先因Electron不支持Browser.getWindowForTarget而观察器/外层exit1（host0），未进入窄窗判断；首败原日志保留。新qparity-controller2改为在已核私有桌面唯一自有Development HWND上SetWindowPos(NOMOVE|NOZORDER|NOACTIVATE)，实际审核iframe295px。M-controller2宿主/观察器/外层exit0，真实方向键切换全文、Tab到变化筛选、跨卡1/A的[0,9)选区及未保存批注经真实host refresh后目标/版本/源/范围/全文和scrollY、composer top精确保留。Default输入桌面及前中后HWND25630512不变，宿主正常退出、私有桌面关闭。argv/cwd/相关环境/stdout/stderr/退出、done/layout/refresh/run-result在D:/latex-writing-checks/review-efficiency-20261122/M-controller*及qparity-controller*；非完整环境快照。

自动布局断言只核页面无横向溢出，不能证明可用：总控实看截图C:/Users/ZLK/AppData/Local/Temp/CodexUiCaptures/ui-bc8d895e3f804ac58ada62e88c1f5bee.png，确认问题模式ABC在295px仍强制三列，批注composer嵌于窄方案列，英文逐字断开、保存按钮文案被裁。此为真实可达产品缺陷，M返修1，M3暂不通过，不发行。原M-access两次787px前提失败及本轮首败保留，不能称窄窗已通过。

M-R1由原Terra做最小响应式布局修复：在受影响窄窗口让问题卡ABC和批注输入/保存动作可读可操作，复用已有媒体查询/布局，不新增配置、框架或依赖；保留宽窗ABC对照、精确跨卡选区与所有草稿/翻译/决定保护。以新隔离正常Development真实窄iframe核内容/控件边界并实看截图，实际键盘到保存并精确读回跨卡批注；补受影响已有最小正确性回归，复用此前刷新/翻译等未变链。一次冻结交包后总控仅审返修diff及必要未覆盖部分，再M4交付；真实论文/P/用户窗口/默认pipe及删除禁令不变。

M-R1最终通过：027ac726源码只在现有max-width:600px查询中将.questionOptions设单列，总控已审完整两文件diff、M-r2-ui/done及精确持久化读回，实看窄窗ui-60c3f581503944c99623370269414890.png：文本、用途、保存/取消均清楚可用；同一宿主1035px恢复三列。真实键盘保存跨卡1/A [0,9)和46项workbench均0，复用总控刷新及之前未变覆盖。无额外产品返修，M返修1；M1-M3完成。完整键盘支持只声明已测方向/Tab/保存路径，不夸为全部快捷键；实网翻译质量未测。

M4现授权原Terra按既有流程预核0.9.63无本地/远端tag、Release或输出冲突后，必要版本/MCP/运行依赖闭包/发行工具检查；复用最终有效功能覆盖，唯一scripts/build.py构建双包及SHA256SUMS，附注tag指向实际构建输入并含双摘要，普通推送、正式Release三附件API摘要核对、同一VSIX实际CLI安装并核manifest/登记。发布安装已获原项目流程授权，不重复询问，不自动重载/重启或包后冒烟，不接触真实论文/P/用户窗口或任何删除。若版本确冲突则按真实事实停该操作交总控，不盲覆盖或重构建。交包后总控只核元数据结案。

## 最终交付

M全阶段完成，返修1。0.9.63正式Release https://github.com/zlinkw/texscholar/releases/tag/v0.9.63 已发布，同一VSIX CLI安装exit0；版本/隔离MCP/依赖闭包/发行工具必要检查通过，仅构建一次。构建输入77cf48704e85f1e750443498ce596e1bc9b7f25b，执行尾2b7bd320均普通同步；附注tag对象792c122b3d668d9da4b9bfb105239da72f04be92指向构建输入，SOURCE-COMMIT及双包摘要准确。

总控以远端ls-remote核tag对象和目标，controller-final-meta.py实读Release API确认非draft/非prerelease、三附件digest与本地同包一致：VSIX 7153c48e18a40fc71ed2fc843f37e08138b69758d239cbdef580c104d3a83645，source.zip 1da3fab8244c1ed14cc4346f6f6e08df37b6dfd7fe8222ae972b9153c41014f5，SHA256SUMS c7f4b0e28b649c66a30b6b5f7ea7cceccbe74800870b3a65ca5af6ed349c4d0c；本机manifest和extensions登记publisher/name/version精确0.9.63、source=vsix/pinned=true。元数据脚本exit0，原API stdout/stderr/process在D:/latex-writing-checks/question-mode-parity-20261124/controller-final-release.*，未重构建或包后冒烟。

本轮新增优化为跨卡原文/方案/问题划词与精确片段范围、保存并切换的批注目标、跨模式草稿可见、推荐取舍/事实依据/范围、段落深审明确入口、暂缓/冲突/未保存稿接收限制及窄窗纵向ABC。现有差异导航、方案对照、历史和恢复经明确打开本项保留。有效覆盖按前述组合复用，所有首败/未测及旧保护事件保留；未测实网翻译质量或所有快捷键。真实论文/P/旧批注/用户窗口未触，未自动reload/restart；安装不代表活动宿主加载，用户重载对应VSCode窗口后启用。桌面MCP旧拒绝仅历史事实，本轮现状未知且未操作。唯一Terra冻结交回全部租约，无在途。

## S阶段：问题模式延迟、事务收尾与接收后导航

2026-11-24用户报告问题模式翻译与批量接收特别慢，6项接收等待约3分钟；随后提出可能是未自动切到下个问题。用户明确选择单人、每次约6项、批接5秒内作为性能验证范围和目标；不扩大压测/并发/数据量或擅定翻译服务SLA。当前源码/正式安装0.9.63，起点master==origin/master==9584fac00fa0114c6358de1eb26adbb93b0439d5、clean。继续原总控与唯一Terra，S返修0。

总控已按diagnose读取现有日志及自动CPU采样，无新性能测试或现场操作。真实13:42宿主日志记录68项，cards正常约0.24至1.05秒、刷新约0.28至1.32秒；一次webview_request到宿主延迟58647ms，不能归为后端事务时间。三份VSCode自动无响应采样重复指向inline_review.js的reviewLocation/lines：每次questionRows为各关联项拆分整份正文、前后行、标记和章节；问题翻译及批接前都反复调用questionTable。翻译另有questionTranslationRun串行及片段重算，须按真实调用链定位，不凭猜测并发或缩短网络超时。备份失败提示为未归属本地提交/远端推进保护，scheduleBackup不等待其完成；不得因截图提示删除该保护、推送论文或假称它造成同步等待。

用户随后截图明确报错：审核宿主事务失败；请核对是否存在待恢复意图：编辑器保存失败；请核对尚未完成的编辑事务。对应review_host_edit.js的doc.save()返回false，不能因磁盘已是目标版本而跳过保存/脏稿/真实宿主校验。第二截图C:/Users/ZLK/AppData/Local/Temp/codex-clipboard-4098bfc6-b060-4230-a1cb-7c4786bbbc7d.png。

现场重要事实：只读稳定读取唯一真稿sidecar发现transaction尚在，commit=f2d0537322d016a432837f39fe5174cc634aceefbf1952cd7aa3452a0bdf57df；files仅Response to Reviewers.tex，checks仅main.tex，owner=false。六项du/eh/es/et/eu/ev均暂标accepted/A；逐字对比不可变事务对象确认Response已经与0-new完整相等、与old不同，main与check-0相等，读取前后state字节一致。事务未清不能当完整成功；不重放接收、不直接清事务/改状态、不覆盖正文。该读取不证明活TextDocument/Webview草稿或迟到写安全。现场仅总控后续按真实合格宿主的既有显式恢复协议协调；Terra无真实写入/默认pipe/恢复权限。所有真稿、模板、旧批注、候选、三稿及范围外暂存继续保护。

原始现场日志/三份cpuprofile及汇总在D:/latex-writing-checks/question-mode-latency-20261124。live-state-snapshot.json及live-intent-snapshot.json含真实内容，只供本地受保护对照，不上传或纳入源码/发行。live-transaction-check.json保存精确结果。用户截图C:/Users/ZLK/AppData/Local/Temp/codex-clipboard-519d2ba8-d52e-4968-a330-86863613898a.png。总控一次进程快照仅见翻译子进程、未见source_review，不能由此猜事务失败原因或杀任何进程。

- [x] S1 Terra在既有边界消除重复全源扫描/片段重算和阻塞，保留问题身份、位置跨越/检查过期、Unicode/TeX、全文/片段、全部批注/草稿及版本/CAS。优先按同一不可变源/版本复用现有结果；真实输入变化必须失效，不增加无关通用缓存或新配置。按三种可证伪原因区分：宿主同步扫描、网络串行/重复请求、事务宿主写入与收尾；现有CPU证据优先。修复当前调用链，补可见等待阶段/实际错误，不能用超时提前返回成功或后台暗接收。
- [x] S2 核清接收的源写入成功而事务未收尾的路径并以隔离真实宿主复现必要边界；补有用的完成/恢复反馈，禁止放宽宿主、脏稿、并发或writer保护。接收成功后若当前问题已无可审核项，准确进入下一有可审核项的问题；若仍有未选项则保留当前问题。没有下一问题、暂缓/冲突/筛选或历史项时给准确结果及可达入口，不把接收当科学问题解决或自动勾问题核对。跨问题共享项不重复处理，全部已选与当前问题已选的范围保持。
- [x] S3 按用户确认只验证单人6项批接，正常Development专属pipe/profile、私有未切桌面；合成文本使用接近现场的68个活动项、已有246总记录/长正文及问题关系作为真实规模上界依据，读写隔离项目，禁止使用真实项目操作或上传真稿。已有用户确认覆盖6项/5秒，可测端到端点击至持久化/界面完成；翻译用确定性慢/失败供应商分离网络时间与队列/界面等待，不增加服务SLA或实网真稿翻译。已有功能组按受影响闭包恢复，保留接收原子性、未完成恢复、跨问题/版本/草稿/批注和消息迟到检查；不改既有测试覆盖/超时。Terra做局部，冻结整包后总控审真实diff，仅补未重叠最终组合。
- [x] S4 修复及必要验证通过后沿已授权原流程唯一构建、正式发布/同包安装最新版；必要现场事务恢复由总控先核真实现场，不能把隔离通过当真稿已恢复。自动重载/重启用户窗口/MCP仍无授权，不以清事务或重启绕过；不能安全完成时交具体最小阻塞。无删除cleanup、论文Git/PDF/编译/新批次。普通提交/推送/fetch，不改历史/远端；支持计划与执行记录随对应功能批集中提交，不另拆每条元数据检查的commit/push。

当前总控只写此计划增量及索引，不独立提交；交Terra后同首个验证通过功能批精确纳入，所有源/测试/UI/隔离配置/Git租约给原Terra，plan/index实现期间不并行写。无在途才冻结交回。小验收与最终组合复用有效结果，不重建历史证明链作为目标。必要真实安全阻断及时交包，其余局部过程只记execution。

S首包2b908aa（源码c131f6a/c18adb9/0c54cdd/a586b42/2b908aa）已冻结、全部租约交回，总控已审全部真实源码/测试/README diff。定位按当前源快照复用、片段差异复用、两模式说明移除、接收后导航、保存失败不报成功及跨卡重复接收拦截方向正确；S-speed9在246总/68活动、长合成正文下六项点击至完成546ms，host/observer/外层0，复用其读回及保护证据，不重测同场景。真实保存false具体原因仍未证明，不能把隔离注入当已修真实拒绝；真稿待恢复事务未动。所有S-speed4中断/其余前台及夹具失败继续保留。

S返修1：翻译仍串行questionTranslationRun，慢请求可让后卡排队，尚未覆盖当前用户完整目标。用户随后明确要求把待译内容合并整段发送，用编号拆回。实施当前可见、已授权且无未保存稿的文本批量合并翻译；用独立唯一编号和精确映射恢复每段，核编号完整/唯一、来源/版本/问题/方案/范围及数学保护，错误不可按返回顺序猜配或写入成功缓存。保留每卡手动/自动、重试/收起、成功内容复用与旧批注身份，过期视图/来源结果丢弃；只走本来选定的翻译供应商，不外发真稿或改用AI。复用现有translate_many/Provider与客户端可见项协议，减少实际调用和无关旧队列阻塞，不新增通用调度框架/配置或猜测服务容量。以确定性慢供应商/错编号/429等最小正确性用例核真实接口及批注映射；无需新服务秒数SLA。当前已测六项批接/保存拒绝链有效复用。README仍有每方案显示句数范围的旧承诺，应随同用户要求去掉该陈旧说明。

新增用户精简要求及批量方向均纳入本S：仅去掉AI理由/取舍/事实变化/范围解释，保留作者原文对照、批注、动作与错误；不删除历史数据。批量定位/源读取/写入/刷新共享为优先方向，现有单次decide-batch/persist保留。当前补充计划不单独提交，由原Terra与本次相应功能批集中纳入；最终所有S目标通过才发布同包安装。

S最终功能审核通过，返修1。基线f432a4b43843dceeef863ace11a7fc372460ada4，后端3ee13deb及客户端f432a4b完整diff/测试已审，编号合批、TeX归属、缺/重号拒绝、纯公式本地、429可见、自动/手动及过期视图隔离符合本轮要求；复用S-r1-translate-test2、workbench-test6/7和真实私有Development S-r1-ui4（13个可见段一次合成供应商请求、分卡译文及item1/A精确批注），总控实看ui-d34e45836e1840489315ec1b041b09c2.png。最后JS修改仅区分自动/手动在途键，test7覆盖；未重跑未变UI或六项批接。原S-speed9六项546ms、savefail3等必要有效结果复用；只代表该隔离规模，不承诺实网翻译速度或所有编辑器保存失败原因已明。

总控补做未重叠实际服务兼容：controller-bing-batch1.py采用当前设置Bing和现有代理规则，仅发送3段合成问题/原文/方案，单次合批实际返回正确中文，编号与$x$/$z$归属还原准确、errors为空、exit0；未发送真实论文或调用AI。request/response/result在D:/latex-writing-checks/question-mode-latency-20261124/controller-bing1.*，不是翻译质量或服务SLA验收。其他服务编号保留未实测，改号时按已核协议明确失败而非猜配。

真实原事务已完成：总控controller-recover-once.py经安装0.9.63的真实HostSession及writer/CAS/资格/脏稿/内容版本保护，对固定f2d053...事务显式recover，exit0，transaction=null；整个状态恰为原状态移除transaction，其余批注/候选/决定/counter等字段相等，Response/main字节、真实Git index及HEAD均不变。证据recover1.*在同根。没有重放接收、直接清事务、FakeHost、重载或重启。前文待恢复记录为当时事实，现已关闭；原doc.save false具体拒绝原因未知，未冒称根因修复。

S4现交原Terra做必要版本/发行检查，实际预核下一版0.9.64无冲突后，既有scripts/build.py恰一次构建，源版本commit/tag双摘要、正式Release三附件及同VSIX安装，禁止自动reload/restart或包后冒烟。此次计划/索引支持更新随版本功能批集中提交，不独立metadata提交；发行安装事实的execution尾先写后冻结，最终由总控实核元数据后与plan/index结案集中提交一次，不每个检查另起commit/push。无真实论文/P/窗口动作、默认pipe探测或删除；如版本/远端/权限冲突按具体事实停相关动作。

S全阶段完成，返修1。0.9.64已正式发布并同包安装，唯一构建输入ba62764f843c0fef91343c0a09ade8bb5ac20488；总控实核远端附注tag对象100e0cee71dfd9c20e679c2c8778bd162b833188及目标一致。controller-release-meta.py实际读取Release API，确认非draft/非prerelease、三附件digest与本地包逐项一致：VSIX db12dc9566f971b1a856b26a2f1edfb52ab71aed5ec1891846db1940ea1c0122，source.zip b5950b4527993d2869cb7cb62ae47a8897f3584bc6e85ce19dd904594aa4bd52，SHA256SUMS 3cc583bc27d6e56f4cd03bfd55b5d52286631b8c6e10cfbd3ed5fb18193e8681；本机manifest/登记为local-research.latex-writing-tools 0.9.64、source=vsix/pinned=true，脚本exit0。原API与process/result在D:/latex-writing-checks/question-mode-latency-20261124/controller-release*。

本轮交付包含同源扫描复用、六项批接提速、可见文本编号合批翻译、接收后下一可审核问题导航、失败防重复及AI说明精简；真实原事务已按上文保护完成收尾。六项546ms仅为已核隔离规模，实际网络耗时、其他供应商编号兼容及原保存false原因仍按上述限制披露。全部首败保留，无重复构建、包后冒烟、自动重载/重启或删除；安装不证明活动窗口加载，需用户重载目标VSCode窗口启用。Terra冻结交回全部租约，无在途；发行执行尾与本次plan/index结案集中提交。

## T阶段：评论列表定位失败

2026-11-24用户报告“论文评论定位失败：Cannot resolve tree item for element 1/[真实root,.codex-review/state.json,e74dbc117a5f4cf4991bfb17187ca9c9,eq] from extension local-research.latex-writing-tools”。当前master==origin/master==4b9dc9cd596277a0c58c6a769187d77141bd89d5、clean，正式安装0.9.64。此错误来自VSCode评论目录TreeView.reveal，不能当成论文正文锚丢失或批注损坏，现场具体触发仍须复现。沿用原总控及唯一Terra，T返修0，目标是消除刷新/切项时可达的节点解析失败并保留准确列表选中和审核页路由，按既有授权验证后发布安装。

静态入口：inline_review.js updateList每次重建TreeItem/parent对象后fire全树，再异步selectReviewItem；现有串行队列合并目标但未固定节点生命周期。需分别用真实调用反馈区分刷新导致旧对象失效、进行中reveal与树重建交叠、当前项已移除/换session、父节点尚未注册等原因。禁止仅吞reveal错误、延时猜等待、无限重试或关闭目录跟随；优先复用稳定身份和现有刷新边界。真实存在的错误与未知保留，不新增无关框架/配置/依赖或性能测试。

- [x] T1 原Terra在现有inline host夹具及正常隔离Development复现原错误，定位负责边界，最小修复；已有队列/选择/评论子节点与父节点、同卡刷新、快速切项、项移除及session变化按受影响调用链验证，真实不存在的项不得选错对象。保留审核页草稿、选区/版本、作者批注及既有决定语义。完整日志与首败保留，UI使用独立profile/专属pipe和CreateDesktopW私有未切桌面，不在Default，不抢焦；无真稿、默认pipe/MCP、用户窗口、删除或重载动作。原定位/翻译/批接功能按未变输入复用，不重跑全部功能组。
- [x] T2 整包冻结交回后，总控审真实diff/复现及必要受影响链，只补未覆盖且能影响交付的组合；完整返修交原Terra。总控不实现自签、不重复同清单。
- [x] T3 最终通过后另派原Terra必要版本/发行检查、唯一构建、正式Release/附注tag及同VSIX安装；预核下一版0.9.65实际无冲突才用。总控核必要元数据，execution尾与plan/index集中收尾。仍不自动重载/重启，不包后冒烟或删除。

本增量与索引先由总控写入但不独立提交，交原Terra随首个验证通过功能批纳入。授权产品/测试/UI/隔离配置/Git租约给原Terra，实施期间总控不并行写计划或测试；无在途才交回。普通精确stage/commit/push origin master/fetch，远端前移或权限拒绝停相关动作，不改历史/remote。真实论文及所有批注/候选/稿件/模板/范围外stage保持，旧原事务恢复事实不重放。

T最终功能审核通过，返修0，基线5121cc450e7e8acc2139d0d5e3b2774a6ef82ea7。总控审完整diff及本机VSCode实际按id解析实现，现场新日志16:33 ep/eq与接收移除的身份/业务顺序一致；旧版正常私有Development T-accept-red门控reveal入口并实际接收移除合成项，真实VSCode拒绝同类Cannot resolve tree item，修复版T-accept-ui同条件选中下一项2、事务为空。门控在调用入口，不冒称现场逐毫秒内部时序已证。总控实看ui-38b71429ea65438393205f667c3e4a41.png，目录选中与审核页2一致，批注节点保留；两轮host/observer/外层0、Default前中后各自不变且GUI私有。复用92项有效定向测试，不重跑同组。

总控独占补controller-tree-final.cjs：在真实workbench/inline调用链注入一次真正reveal失败，同时两次刷新并切到项2、追加作者批注；原错误明确reject，队列继续选中最新项2及其最新批注，未调用decide/decide-batch，exit0。证据在D:/latex-writing-checks/question-mode-latency-20261124/controller-tree-final*。首次读取两个UI process文件漏-run后缀只读失败，随后按实际文件名核实，未改日志；Terra全部首败/未复现对照保留。无剩余阻塞，允许T3按原范围必要检查、预核0.9.65无冲突后唯一构建及同包正式发布安装。计划/索引支持更新随版本批纳入，交付execution尾留总控集中结案；不自动重载/重启、包后冒烟或删除。

T全阶段完成，返修0。0.9.65正式发布并同包安装，唯一构建输入23690cc69572933be3967c9c74a61ea1d00ed615；必要版本/MCP/发行工具检查通过。总控实核远端附注tag对象fe3a854862e1ff2e5dea8418414668b2008f54db及构建目标、SOURCE-COMMIT与双包摘要；controller-tree-release-meta.py实读Release API确认非draft/prerelease，三附件digest与本地同包一致，实际manifest及登记为local-research.latex-writing-tools 0.9.65、source=vsix/pinned=true，exit0，完整摘要见execution。API原始输出/退出与结果在D:/latex-writing-checks/question-mode-latency-20261124/controller-tree-release*。

修复解决接收移除旧项与列表定位交叠的已复现路径，未改正文定位、作者批注或接收语义。真实论文/P/草稿/范围外stage及用户窗口本轮未操作；旧真实保存false原因等历史限制仍保留，不夸为全部故障已修。无重构建、包后冒烟、删除或自动重载/重启；安装不证明活动宿主已加载，需用户重载目标VSCode窗口启用。全部租约已交回、无在途，execution尾与plan/index集中结案。

## U阶段：返修上下文、无跳转接收、问题目录、自动备份与方案选择

2026-11-24用户明确要求返修交接仅提供对应批注内容和状态，其余个人习惯、论文要求/背景、原文/候选、其他批注由AI像读取SKILL一样按需查看；随后补充接收时不要跳到源码再回审核页。两个目标均连续实现并按既有授权验证、发行安装。起点master==origin/master==7f0af3b7a0f2357f2af43faf25c19cb0960b6141、clean，已安装0.9.65；沿原总控及唯一Terra，U返修0。

已核入口：inline_review.addRequests默认附件包含完整original/全部options/旧快照、paper_background/personal_prompts及完整反馈协议；read_context/read_feedback随后又自动附加背景、习惯和协议。仅缩短附件而下一次工具再次全量灌入不满足目标。read_paper_background、read_personal_prompts、read_file_roles、get_instructions及ids/scopes定向读取已经存在，应优先复用并明确读取指引，不新建通用检索/RAG或资料副本。read_context默认所有pending及known_feedback完整附件收据的语义必须准确：精简附件不得冒充已有原文/全部方案，不能继续发送这种收据让AI跳过必要内容。共享接口变化以必要消费者组有界回归，旧入口及明确全量读取能力保留。

接收跳转来自review_host_transaction获取不可见文档时showTextDocument(preserveFocus:true)，其显示仍能替换审核页所在组；共享applyHostEdit依赖TextEditor.edit。目标是已有受保护事务后台编辑/保存文档，审核页不被替换、焦点/草稿/阅读位置不跳。优先既有VSCode文档/工作区编辑API，必须保留宿主资格、writer、确切version/text、脏稿拒绝、迟到作者修改拒绝、保存结果和中断恢复；不可用磁盘直写、隐藏盲保存或先切走再跳回冒充无感。共享helper的migration/legacy调用若受接口变化影响须一并处理而不操作真实迁移。

- [x] U1 原Terra按强相关批次收窄返修附件：默认只含本次明确范围内的作者批注正文、状态和必要准确身份/版本/文件/选区/用途及极短读取入口，不自动附个人/论文资料、完整原文/ABC、无关批注或全协议。所选、本项、明确全部入口保持各自范围；旧版/上一轮/暂留/译文/问题批注保留精确定位，可用现有工具显式取得其不可变内容，不截断作者文字或改写状态。连同CLI/MCP实际读取链按需化，资料/规则须可发现、可获取，正式写作仍须读适用作者约定。默认返修读取不能隐式读所有pending或又附其他层资料；明确全量请求继续支持。不自动改全局SKILL。
- [x] U2 原Terra最小修复单项/批量接收在审核页可见时的后台编辑保存，保持所有事务和活编辑器数据保护。必要共享调用方、单测与文档同批；正常私有Development用源码未打开的同组审核页实际单项及多文件批接，核审核页从未被源码替换、Tab/焦点/三稿及最终持久化正确；保存拒绝、脏稿和并发作者编辑继续真实拒绝。无性能测试/新阈值，不重跑未变功能组。
- [x] U2b 底部同一快捷目录随模式联动：段落模式保留文件树，问题模式按完整问题身份分组，跨文件关联及共享项准确显示，未绑定项单列；选择问题或关联项须在问题界面定位，不静默切段落。保留暂缓/冲突、刷新与旧会话树保护、三稿及批注选区；明确深审入口仍可切段落。私有 Development 验证模式切换、跨问题与跨文件、共享项及未保存批注。
- [x] U2c 用户明确授权本项目自动备份包含既有暂存、已跟踪修改及未忽略正式新文件，并普通推送已有本地提交；此授权取代本功能旧的范围外暂存和人工提交排除。保持忽略规则及审核运行数据、临时文件排除，保留仓库身份、私有目标、单写、恢复和并发保护；区分本地领先与远端推进／分叉，不强推或改写历史。合成仓库验证成功、失败恢复及隐私边界；不操作真实论文仓库。
- [x] U2d 问题模式扩大批量选方案的命中区域：单击方案框非交互区域选择对应项和方案，重复切换不增加项目；保留原复选框／下拉框及取消操作、选中视觉和键盘焦点。拖选文字、批注及内部按钮不误触；暂缓、冲突、过期、草稿和事务保护不弱化。私有 Development 验证 B/C 切换、取消、共享项、计数、拖选和按钮，源与审核状态不变。
- [x] U3 整阶段局部验证通过后冻结交包，总控审真实diff、精简附件及实际MCP返回/按需取回、无跳转真实宿主链，只补未覆盖必要组合；必修交原Terra，不总控实现自签。旧批注及数据保护不得因节省上下文而减弱。
- [x] U4 最终通过后另派原Terra预核下一版0.9.66实际无冲突、必要版本/发行检查、唯一构建及同包正式发布安装；总控核元数据并集中结案。不自动reload/restart，不包后冒烟或删除。

仍为普通Windows原仓，分批每批最多8源码/测试/文档文件及2至3强相关问题，按依赖顺序而非凑数拆批。当前总控只写完整plan/index增量，交Terra随首个成功功能批纳入，不单独提交；实施期间全部产品/测试/UI/隔离配置/Git租约给原Terra，总控不并行写/测。仅隔离合成项目、专属pipe/profile，UI遵循CreateDesktopW私有未切桌面、不在Default及前台输入保护，截图实看保留。真实论文/P/任何作者稿件、批注、模板、范围外暂存、默认pipe/MCP和用户窗口不操作；不发送真实内容至外部服务/AI，无cleanup/删除。普通精确stage/commit/push origin master/fetch，远端前移/权限冲突停相关动作，不reset/rebase/merge/force/改remote。pwsh7、UTF8、Python -B -X utf8；首败与未知保留，局部过程记execution，只有完整交包或实质阻断发必要消息。

U3最终功能审核通过，返修0，冻结基线f5ed87e8529d782fc18e7f7a3d77844aa9a4efc8。总控审完整相关diff、共享文档编辑/事务消费者、返修附件与MCP按需协议、备份暂存选择/历史及私有排除、目录模式和方案选择链；复用各局部真实证据及94项前端、12项MCP、后台编辑和7/10项备份定向覆盖，首败不改签。U-handoff-mcp实际附件参数可定向读批注及原版、显式取资料/角色/规则，默认无全量pending或资料注入；接收使用WorkspaceEdit和真实文档版本保护，不显示源标签。

总控独占U-controller3正常私有Development补未重叠组合：底部问题目录切R1-Q2选正文2/B，再切R1-Q1选回复a/C，通过真实页面接收全部已选；读回两文件准确替换、accepted_option及transaction空、项5原批注逐字段不变；TreeView最终待审由7到5且移除两项，模式仍question。持续Tab事件为空、active始终论文审核，无main/reply标签。host/observer/外层均0，Default及前中后HWND4066030一致、GUI不在Default、私有桌面关闭；总控实看ui-97f91cdeabc546f7a1de9273d14d86c9.png。证据D:/latex-writing-checks/review-efficiency-20261122/U-controller3.*及u-controller3。

总控外置setup首轮u-controller1因复用脚本的循环name覆盖变量，在prepare复制前FileNotFound退出1，无UI或业务执行，原目录保留；修正后新u-controller2业务及无源Tab链0，但截图在目录异步刷新完成前，不能用该截图签最终目录；新u-controller3增加真实目录收敛条件并通过，不修改产品或旧日志。外置setup脚本在D:/latex-writing-checks/question-mode-latency-20261124/setup-u-controller.py；首次命令输出保留会话记录。

真实论文仅按用户新增明确许可普通推送既有323f78c旧格式提交，实时远端已核一致；未新stage/commit稿件或备份全部真实文件，当前自动任务及旧提示是否更新未核。其余产品验证均隔离，无真实MCP/窗口/资料写入；无删除、重载或重启。U4现在可按原授权预核0.9.66无冲突、必要版本/发行检查、恰一次构建及同包正式发布安装；本plan/index支持变更随版本批纳入，发行execution尾留总控最终元数据核对后一并结案。

U全阶段完成，返修0。0.9.66正式发布并安装同一VSIX，唯一构建输入d117c52ab97b5e7f3c4f9c4b0ce9d1f2973c10df；必要检查通过，版本检查首次缺PYTHONPATH及一次shell引号失败保留，修正后的version2为0。总控核远端附注tag对象9731e11aeb9c187207d151df51aaf3881ca1f9ec及目标、SOURCE-COMMIT/双包摘要；controller-u-release-meta.py实读Release API确认非draft/prerelease、三附件digest与本地包一致，实际manifest/登记0.9.66、source=vsix/pinned=true，exit0。完整摘要及构建/安装命令见execution，API原始输出/退出在D:/latex-writing-checks/question-mode-latency-20261124/controller-u-release*。

发布安装无重构建、包后冒烟、删除或自动重载/重启；用户重载目标VSCode窗口后启用界面/自动备份变更，现有TeXScholar MCP连接需重启后使用新版按需读取。真实当前稿件未在本轮手动stage/commit，实际自动备份重试和旧提示是否刷新未核，不声称已全量备份真稿；只推既有323f78c的事实保留。全部租约已交回、无在途，执行尾和计划索引集中结案。

## V阶段：按具体批注限定返修消息

2026-11-24用户复核0.9.66后明确：剩余批注也由AI主动查询，返修消息仅放用户添加返修批注的那些批注。当前起点496740d497c9dfe722b3e0b108eb82e34e922e2b、master同步clean；继续原两角色，V返修0。本代将交接从审核项粒度收窄到本次新增/编辑或作者明确选择的具体request身份，不能因同item而附上其他旧/上一轮/暂留批注，不以缩短资料为已满足批注范围。

已核saveNote丢弃后端feedback返回的request，handoffSavedNote只传c，addRequests用feedback-context --id而打包整item的所有待处理/暂留批注；编辑、保存并切换、失败重试及批选交接共享链须完整处理。优先复用后端现有request精确身份、当前批注管理选择器与MCP定向读取，不新增按时间猜测、全局已发送标记或第二份批注状态表。只保存不交接仍保持；保存并交接直接只附该笔成功保存的批注，重试必须固定原snapshot且不重复保存。普通工具栏/所选项交接需要作者明确指定要发送的批注，可沿现有选择UI完成，明确全选能力保留，但不隐式把全部旧批注发给AI。其余批注保存在唯一状态中，可由AI按需读取；不暗归档/删除/解决。

- [x] V1 原Terra实现精确request级附件、必要服务返回值/调用方/批选和失败重试；保留project/state/session/item/version/request/状态/用途/选区及仅所选批注正文，不附其他批注、资料、完整原文/ABC或协议，不伪造known_feedback。新建、编辑、跨卡问题/译文、旧版、暂留、同文不同ID、迟到变更均依原身份/版本保护，不按文本猜配。真正有变更要明确拒绝或让作者重选，不扩大范围。README/交接文案与实际行为一致，AI其余所需上下文仍通过现有工具按需获取。
- [x] V1b 精简 AI 论文助手实际任务提示词，仅保留明确任务、项目身份、版本和必要按需工具入口；不自动注入批注、论文资料、个人习惯或完整协议。历史迁移资料保留原来源及范围，不将待审意图升为已批准要求。
- [x] V1c 作者习惯和论文要求允许为空，未明确设置时不从历史注释、迁移资料或模板自动填充；后续作者明确写入仍可用。保留旧资料和候选 proof 绑定，真实既有资料若需重置由总控核具体范围并协调，执行者不写真稿或 profile。
- [x] V2 局部定向测试和正常私有Development核同item至少三条旧/暂留批注加本次新增或编辑，实际附件只含明确request且状态逐项准确；重试不重新保存、不扩大，作者多选跨项精确输出，底层其余notes/state/对象不变且可按需查回。总控冻结后审真实diff/消费者及只补未覆盖必要组合，不重复同组。
- [x] V3 最终通过后另派必要版本/发行检查、实际预核下一版0.9.67无冲突、唯一构建及同包正式发布安装；总控核元数据集中结案。不自动reload/restart或包后冒烟。

当前总控仅写本plan/index支持增量，不独立提交，交原Terra与首个成功功能批纳入；产品/测试/UI/隔离配置/Git全部租约给原Terra，原总控不并行写/测，整包完成且无在途再交回。仍普通Windows原仓，pwsh7/UTF8/Python-B-Xutf8，精确成功批普通commit/push/fetch核一致；远端前移/权限冲突停相关动作，不reset/rebase/merge/force/改remote。只用合成隔离项目、专属pipe/profile、CreateDesktopW私有未切桌面，不在Default且前台输入保持，截图实看保留。真实论文/P/批注/三稿/暂存/用户窗口/默认pipe及MCP不操作，不外发真稿，无文件/对象/截图删除或cleanup。旧失败及未知完整保留，无新增性能测试。

V1至V2最终通过，返修0，冻结源码ed1ad8be8c993667c5019406333b132048138ff7。总控审精确request返回、选择器、重试快照及二次状态核验，核日常任务不再预读资料；明确机器配置任务保留安装说明。复用V-workbench-test8的94项、V-writing-test4目标组、V-mcp-tests3的12项及V-handoff9正常私有Development有效覆盖，原始process均exit0；实看ui-a89b85523103460aac81b239ca83de79.png。附件接入为隔离桩，不称实际桌面MCP交接；V8人工占位及全部首败保留，不签成功。筛选资料返回partial和revision=null，写前须完整读取，未弱化全数组CAS。

按用户本轮明确空要求授权，总控独占完成真实profile最小重分类：paper_id=1、revision3→4，112条历史constraints改为other并标明历史原注释、非当前要求，原scope随条目保留；152条原文/source/evidence全部保留，其余40条逐字段不变，22个候选proof来源摘要不变。个人习惯本来为空且保持，当前constraints实际为0。使用原writer_lock_at及paper_background.write完整读取/CAS，无FakeHost或源写入；前后state原字节、aliases、roles、personal一致。controller-v-profile.py先只读预览，再明确--apply exit0，baseline/selection/planned/result及实际argv/cwd/stdout/stderr/exit保留在D:/latex-writing-checks/question-mode-latency-20261124/v-real-profile与controller-v-profile-apply.*，原文仅本地保护不上传。此授权仅改变既有历史资料分类，不从中自动提炼习惯或规则；后续作者明确写入仍可用。

V3现可由原Terra预核0.9.67实际无冲突，完成必要版本/MCP/发行检查、唯一scripts/build.py构建、附注tag及正式Release三附件摘要核对，同一VSIX CLI安装并核manifest/登记。支持plan/index随版本批纳入，execution发行尾留总控与结案集中提交。复用有效功能证据，不重复UI、真实profile操作或包后冒烟；不自动重载/重启，不触真实论文/用户窗口/默认pipe，不删除。总控仅在交包后核发布安装元数据。

V全阶段完成，返修0。0.9.67正式发布并同包安装，唯一构建输入5979037e47a702b97f0e56d0c60471db129f6f04；必要版本/隔离MCP/发行工具检查均0。总控实核远端附注tag对象d172400d26050deff94fffdb589f61f0b692da79、目标与SOURCE-COMMIT/双包摘要；controller-v-release-meta.py读Release API核非draft/prerelease、三附件digest与本地包一致，实际manifest及登记为0.9.67、source=vsix/pinned=true，exit0。完整摘要及实际构建/安装命令见execution；API原始输出/退出与结果在D:/latex-writing-checks/question-mode-latency-20261124/controller-v-release*。

返修交接仅附本次新增/编辑或明确选择的具体批注，其他批注由AI主动查询；日常助手提示不自动附资料与批注，角色/规则/个人习惯/论文资料可按需读取。真实当前习惯与论文要求均为空，历史原文和候选绑定保持，后续提炼由作者指定会话执行。实网AI与真实桌面附件接收端未测；未自动重载/重启、包后冒烟或删除。用户重载目标VSCode窗口并重启现有MCP连接后启用新版。全部租约已交回、无在途，执行尾与计划索引集中结案。

## W阶段：接收后清理历史与当前返修隔离

2026-11-24用户报告已接收后旧批注仍存在并混入提交，同时要求可复制提示词供其修改会话从历史注释提炼个人及论文习惯。随后明确纠正：接受后不能继续保存历史，防止长期占空间；此要求取代本代最初保留已完成历史供查看的设计。提示词由总控直接提供，本开发代不擅自提炼或再填资料。起点master==origin/master==51c7b8d23d6c13f38aae417e33ca5a1ab82bfaf0、clean、已安装0.9.67，原两角色不变，W返修0。

只读真稿核对：当前transaction为空；18条previous_feedback批注所在项accepted而批注仍open，另有rework项上一版open3条及当前open2条，当前closed5条。源码decide仅关闭edit.requests，未处理previous_feedback；feedbackRows混列两代全部状态，V交接选择器只检查身份并未过滤已关闭；CLI feedback_context和MCP feedback_packet把任何open/held作为可返修。因此对象保留和实际待办混杂确有区别，不能只把问题归因于窗口未重载，也不能据“旧”批量删除或认定所有未处理意见已解决。

- [x] W1 原Terra补原决定事务中两代批注生命周期：接收成功后清除已完成批注和不再需要的候选历史，不增加历史库、隐藏存储或备份副本；拒绝遵循一致的已完成生命周期。保留held、真正未完成项、共享引用及当前事务恢复/未备份已接受正文所必需的最小数据。优先复用review_checkpoint现有引用分析/压缩协议，保持作者正文和备份正确，不能提前删事务恢复对象。已决定但旧note仍open须有兼容清理/读取语义，不假称科学问题逐条已证明。真实旧数据先精确预览受影响记录/对象及受保护事务，由总控独占协调，不直接写真稿。
- [x] W2 批注管理、当前卡/目录计数、返修选择器、附件、CLI/MCP反馈消费者一致排除已完成历史；不能让“全选当前范围”暗带旧记录，也不能只从UI隐藏而仍无限积累。V保存并交接单笔、明确多选和重试固定快照保持；未处理上一版与held仍可查询继续。旧候选物理回收严格按引用与既有已备份安全门，完整文件删除遵循safe-delete-paths精确目标预核/一次确认/直父目录短叶名，当前不执行真实或隔离文件删除，不重跑cleanup apply组。
- [x] W3 局部先复现决定后上一版仍进入反馈及关闭项仍可选的真实调用链，再修复并验接收/拒绝、旧数据、held、当前未处理/旧版未处理、同ID镜像、附件身份、迟到变化与事务失败不提前丢数据；正常私有Development实际管理/选择/交接，核已完成记录实际退出存储、未完及必要恢复引用保持。对象删除执行边界可用mock验证精确目标和调用契约，不真实删除文件。复用V有效链，不机械全组、无性能阈值。冻结交包后总控审diff及只补未覆盖组合；通过后另派必要下一版无冲突预核、一次构建及正式同包发布安装。
- [x] W4 最终通过后预核0.9.68实际无冲突，必要版本/MCP/发行检查、唯一构建、正式Release与同VSIX安装，总控核元数据集中结案。物理旧缓存未删除，不以发布安装宣称已释放磁盘空间。

当前总控只改plan/index支持增量，交原Terra随成功功能批纳入；全产品/测试/UI/隔离配置/Git租约整体给原Terra，总控停止并行写测。每批2至3强相关问题、最多8源码/测试/文档文件，普通精确commit/push/fetch，远端前移停相关操作，无reset/rebase/merge/force或remote改变。只用新隔离根/专属pipe/profile，正常私有未切桌面实看截图且Default前台保持；真实论文/P/state/批注/草稿/暂存/用户窗口/默认pipe/MCP无写入，无完整文件删除/cleanup执行/实网AI/自动重载重启。首败/未知完整保留；用户已授权已完成历史退出存储，保护仍未完成/held及必要恢复数据，真实文件精确目标另按删除规则处理。完整交包交回租约后总控再决定必要现场操作及发行。

W首次冻结358a34c最终审核未通过，W返修1：新加_decision_pruned在每次有批注接收的事务对象中复制整份state-before，但实际recover及宿主恢复无消费者，仅新增测试读取该副本。它不是当前恢复协议必需字段，违背不额外存历史及最小数据要求；去掉这份全状态副本和对应仅镜像实现的断言，恢复链继续以原old/new正文和transaction为准，验中断后正常完成且未完/held不丢。总控已审相关diff及实看W-ui-run3截图，之前正确功能与有效局部覆盖按未变部分复用。真实prune-completed只读预览exit0：23条已决定非held记录（5 current closed、18 previous open），未apply、未删文件。候选旧对象仍按已核备份检查点及共享依赖安全门处理，不把未运行的物理回收称已完成；返修还须明确指出正常备份与compact/cleanup实际接通情况，以确定本次实际可释放范围，而非仅描述安全门。

W-R1最终功能通过，冻结cd83e3f5bf83ddce00013d1a250b3840b4137755，返修1。总控审新增自动备份→精简的实际调用、无变化重试和备份成功/精简失败的分别报告、session/version/blob/HEAD/origin校验、held/待复核及传递依赖保护；无用全state副本已移除。复用W-r1-lifecycle3七项、backup7两项、backup-extra2两项exit0和W原消费者/UI有效覆盖，不重复同组。自动备份远端确认后只释放可精简候选引用，未接通物理删除，拒绝项对象仍按原成果收尾；这些限制不伪称已解决。

总控真实现场按原writer lock和精确SHA执行prune_completed/persist({})：移除23条已决定非held记录，完整expected-state比较通过，其他状态字段未改；剩余5条均rework/open，MCP反馈只读返回5条，transaction空。controller-w-prune.py首次进程exit1发生在写后反馈包全体比较：包内state SHA必然变化，属于总控断言过宽，不是写失败；未重放，后续只读readback exit0确认结果。首败/argv/stdout/stderr及readback保留D:/latex-writing-checks/question-mode-latency-20261124/controller-w-prune*，未复制整份旧state作为历史。首次脚本中source/index/对象逐字后置断言尚未运行，不能称它们已实测通过；该操作代码路径仅原sidecar元数据写入，未触源/P/窗口或物理文件删除。

现场只读对象核对：957对象中407个当前无引用，合计68733494字节；state无全局成功checkpoint，saved_done提交4943bebea35d7737f28687d3e736e6bfc1ac041a，未触发原成果收尾或清理。物理缓存尚在，不声明磁盘已释放；完整文件删除仍保留现有精确目标和检查点许可边界，不借本次元数据清理绕过。W4只负责已通过代码的正式同包交付，不追加真实备份/删除/重载/重启或包后冒烟。计划索引支持变更随版本批纳入，execution发行尾留总控集中结案。

W代码交付完成，返修1。0.9.68正式发布并同包安装，唯一构建输入a8c59927a01bafd397d2b8436e09fca6569c1ade。总控实核远端附注tag对象e0ed041f750ccd2561de1f61da3822479015f5f4、构建目标及SOURCE-COMMIT/双包摘要；controller-w-release-meta.py实读Release API确认非draft/prerelease、三附件digest与本地包一致，实际manifest/登记0.9.68、source=vsix/pinned=true，exit0，原日志在D:/latex-writing-checks/question-mode-latency-20261124/controller-w-release*。必要版本/MCP/发行工具检查通过；W4-version导入路径首败、只读查询错误和全部前期失败原样保留。

本交付解决已完成批注仍进入返修、决定后两代批注累积，以及已确认自动备份后候选引用未精简。既有407个无引用对象文件未物理回收，这是仍未完成的磁盘清理项；须按原检查点和精确文件规则另行处理，不把引用释放等同空间释放。未自动reload/restart、包后冒烟或文件删除；新界面需用户重载目标VSCode窗口，现有MCP需重启连接才加载新版，旧任务包应重新生成，不能手改版本绕检查。完整可复制习惯提炼提示词已给用户，不自动填资料。全部租约已交回、无在途，执行尾与plan/index集中同步。
