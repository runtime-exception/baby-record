# 宝宝成长记录系统

> 家庭内部使用的宝宝成长记录系统：记录宝宝每天的喂养、睡眠、换尿布、补剂、体温、活动事件，提供查询、统计分析与数据可视化，并为未来 AI 分析预留数据底座。

项目采用 pnpm monorepo，包含 **NestJS 后端、Vue 3 Web 前端、原生微信小程序和共享包**。Web 前端与后端支持通过 Docker 一键部署（单镜像内置 nginx + Node，可连接外部或 Compose 中的 PostgreSQL）。

---

## 目录

- [功能特性](#功能特性)
- [界面预览](#界面预览)
- [技术栈](#技术栈)
- [项目结构](#项目结构)
- [快速开始](#快速开始)
  - [方式一：Docker 一键部署](#方式一docker-一键部署推荐)
  - [方式二：本地开发](#方式二本地开发)
    - [启动后端](#启动后端)
    - [启动 Web 前端](#启动-web-前端)
    - [微信小程序本地开发](#微信小程序本地开发)
    - [小程序真机与体验版联调](#小程序真机与体验版联调)
- [环境变量](#环境变量)
- [API 文档](#api-文档)
- [数据库设计](#数据库设计)
- [相关文档](#相关文档)

---

## 功能特性

- 👶 **多宝宝 / 多记录人**：所有记录挂 `baby_id` 与 `creator_id`，支持多宝宝、多家庭成员（爸爸/妈妈/爷爷奶奶/姥姥姥爷）协同记录。
- 📝 **六大记录域**：喂养、睡眠、换尿布、补剂、体温、活动事件；睡眠支持「开始/结束」快捷计时录入。
- 📏 **身高体重与成长趋势**：在「其他」中记录身高/体重，统计页按月龄叠加 WHO 儿童生长标准的同龄高位（P97）/低位（P3）参考曲线，并显示宝宝处于参考区间的百分比；首页月龄旁直接展示最新测量。
- 📊 **统计与可视化**：按日 / 7 天 / 30 天 / 自定义区间聚合统计，前端基于 ECharts 呈现趋势图与仪表盘。
- 🧩 **领域驱动模块化**：每个业务域自成 NestJS 模块，统计 / 仪表盘 / 间隔分析作为只读聚合层复用底层事件。
- 🗄️ **原始事件优先**：保留完整原始事件（不丢弃字段、不只存聚合结果），为生长曲线与 AI 分析留足数据底座。
- 🛡️ **统一契约**：统一响应格式 `{ code, message, data }`、统一异常处理、全局 DTO 校验、Swagger 自动文档。
- 🔐 **访问认证**：微信小程序登录、Web 扫码登录和按宝宝授权的家庭成员管理。
- 💤 **智能哄睡提醒**：按宝宝月龄和最近醒来时间实时显示正常清醒、进入哄睡窗口或清醒过久状态。
- 🐳 **一键部署**：多阶段构建的单镜像，内置 nginx 反代 + Node 运行时，自动建表与种子数据。

---

## 界面预览

> 以下为系统主要界面截图，左右滑动可查看全部页面。每张截图统一宽度并保持原始宽高比，避免图片过大导致页面过长。

<table>
  <tr>
    <td align="center"><img src="./docs/主页.jpg" width="300" alt="主页"><br><sub>主页（仪表盘）</sub></td>
    <td align="center"><img src="./docs/记录页面.jpg" width="300" alt="记录页面"><br><sub>记录页面</sub></td>
    <td align="center"><img src="./docs/喂养详情页.jpg" width="300" alt="喂养详情页"><br><sub>喂养详情页</sub></td>
    <td align="center"><img src="./docs/睡眠记录.jpg" width="300" alt="睡眠记录"><br><sub>睡眠记录</sub></td>
    <td align="center"><img src="./docs/纸尿裤更换.jpg" width="300" alt="纸尿裤更换"><br><sub>纸尿裤更换</sub></td>
    <td align="center"><img src="./docs/其他记录.jpg" width="300" alt="其他记录"><br><sub>其他记录</sub></td>
    <td align="center"><img src="./docs/宝贝信息页面.jpg" width="300" alt="宝贝信息页面"><br><sub>宝贝信息页面</sub></td>
    <td align="center"><img src="./docs/成长统计.jpg" width="300" alt="成长统计"><br><sub>成长统计</sub></td>
  </tr>
</table>

## 技术栈

| 层 | 选型 |
|---|---|
| 语言 | TypeScript 5 |
| 后端框架 | NestJS 11 |
| ORM | Prisma 5 |
| 数据库 | PostgreSQL 15+ |
| Web 框架与路由 | Vue 3 + Vite 6 + Vue Router 4 |
| Web UI 与样式 | Konsta UI 5 + Tailwind CSS 4 |
| Web 状态管理 | Pinia |
| Web 图表 | ECharts 6 + vue-echarts |
| Web PWA | vite-plugin-pwa |
| 微信小程序 | 微信原生框架（TypeScript、WXML、WXSS） |
| API 文档 | Swagger / OpenAPI |
| 包管理 | pnpm 11 workspace |
| 部署 | Docker + docker-compose |

## 项目结构

```
baby-record-system
├── apps
│   ├── backend              NestJS 后端
│   │   ├── src
│   │   │   ├── modules      业务模块（baby/user/feeding/diaper/sleep/...）
│   │   │   ├── common       横切关注点（filters/interceptors/pipes/...）
│   │   │   ├── config       配置（@nestjs/config + Joi）
│   │   │   └── prisma       PrismaService + 种子数据
│   │   └── prisma/schema.prisma
│   ├── frontend             Vue 3 Web 前端
│   │   └── src
│   │       ├── views        页面（dashboard/record/history/statistics/...）
│   │       ├── components   业务组件
│   │       ├── design-system 通用 UI 组件
│   │       ├── api          接口封装
│   │       ├── stores       Pinia 状态
│   │       └── router       路由
│   └── miniprogram          微信原生小程序
│       ├── src
│       │   ├── app.json     页面注册、底部导航和全局配置
│       │   ├── app.ts       应用入口
│       │   ├── app.wxss     全局样式
│       │   ├── pages        首页、记录、历史、统计、登录、家庭管理等页面
│       │   ├── components   复用组件（如 record-form）
│       │   ├── lib          API 请求、登录会话、宝宝切换和格式化工具
│       │   └── assets       图标等静态资源
│       ├── build.mjs        打包并生成微信开发者工具项目配置
│       ├── tsconfig.json    TypeScript 类型检查配置
│       ├── test/smoke.cjs   小程序冒烟测试
│       └── dist             构建产物，供微信开发者工具导入
├── packages
│   └── shared               共用的类型、常量和业务工具
├── docs                     设计文档 / ER 图 / API 总览 / schema.sql
├── Dockerfile               多阶段构建（前端构建 → 后端构建 → 运行时）
├── docker-compose.yml
├── nginx.conf               nginx 反代配置（SPA + /api + /docs）
├── entrypoint.sh            容器启动脚本（种子 → 后端 → nginx）
└── pnpm-workspace.yaml
```

## 快速开始

### 方式一：Docker 一键部署（推荐）

单镜像内置 nginx + Node，启动时自动执行 Prisma 数据库迁移。默认连接外部 PostgreSQL，也可启用内置 PostgreSQL。

**连接外部 PostgreSQL（默认）**：

```bash
# 首次部署时复制模板，已有 .env 时直接编辑已有文件
cp -n .env.example .env
# 填写微信凭据，以及 DATABASE_URL 或数据库分项参数
docker compose up -d --build
# 访问 http://localhost:8080
```

**启用内置 PostgreSQL**（启动时执行迁移）：

编辑 `docker-compose.yml`，取消注释 `postgres` 服务、`app.depends_on` 与 `volumes`。使用内置数据库时，将 `DATABASE_HOST` 设为 `postgres`、`DATABASE_PORT` 设为 `5432`，并清空外部连接串。

```bash
docker compose up -d --build
# 访问 http://localhost:8080
```

> 镜像构建过程：① 构建前端 → ② 构建后端 → ③ 运行时镜像安装生产依赖、生成 Prisma Client、复制产物，由 nginx 反代 `/api` 与 `/docs` 到后端 NestJS。

### 现有宝宝迁移

先备份数据库并在副本执行 Prisma 迁移。迁移会把宝宝 ID 从连续整数改为 16 位小写十六进制随机码，并同步改写记录、成员和配置中的宝宝外键。每个旧宝宝在管理员认领后开放访问，原记录与署名继续保留。部署者在后端运行目录生成认领码，将它和 16 位宝宝 ID 私下交给对应家长。家长在 Web 端用微信扫码登录后，打开「绑定已有宝宝」页，勾选「我有旧宝宝认领码」，填写 ID、身份和认领码。

```bash
# 从项目根目录在 Docker 部署中生成指定宝宝的认领码，默认 24 小时失效
docker compose exec -w /app/apps/backend app node dist/prisma/claim-baby.js a1b2c3d4e5f60718
# 查看旧配置，再将指定配置复制给指定宝宝
docker compose exec -w /app/apps/backend app node dist/prisma/assign-legacy-config.js list
docker compose exec -w /app/apps/backend app node dist/prisma/assign-legacy-config.js food 12 a1b2c3d4e5f60718
```

配置类型为 `food`、`supplement` 或 `exercise`。已有引用的配置随历史记录迁移。旧的全局配置保留给部署者按归属分配。分配命令遇到目标宝宝已有同名配置时保留当前配置，确需覆盖时显式传 `--replace`。

### 方式二：本地开发

本地开发需要 Node.js 22+、pnpm 11 和 PostgreSQL 15+。以下命令均从仓库根目录执行。

#### 启动后端

```bash
pnpm install
cp -n apps/backend/.env.example apps/backend/.env
```

启动 PostgreSQL，在 `apps/backend/.env` 中将 `DATABASE_URL` 设为本地开发数据库的完整连接串。微信登录和 Web 扫码登录需要填写同一小程序的 `WECHAT_APP_ID` 和 `WECHAT_APP_SECRET`。AppSecret 只配置在后端。

```bash
pnpm --filter @baby-record/backend prisma:deploy
pnpm --filter @baby-record/backend prisma:generate
pnpm dev:backend
```

后端默认 API 地址为 `http://localhost:3000/api/v1`，Swagger 文档在 `http://localhost:3000/docs`。

#### 启动 Web 前端

在另一个终端启动 Vite，然后访问 `http://localhost:5173`。如修改了后端端口或 API 前缀，在 `apps/frontend/.env` 中同步调整 `VITE_API_BASE_URL`。

```bash
cp -n apps/frontend/.env.example apps/frontend/.env
pnpm dev
```

#### 微信小程序本地开发

1. 完成[后端启动步骤](#启动后端)，确认 `apps/backend/.env` 中已填写微信凭据。
2. 将命令中的 `wx你的AppID` 替换为与后端配置一致的 AppID，再从仓库根目录构建。

   ```bash
   WECHAT_APP_ID=wx你的AppID pnpm build:miniprogram
   ```

3. 安装并打开微信开发者工具，导入生成的 `apps/miniprogram/dist`，在模拟器中编译并测试登录。构建会生成 `project.config.json`，默认连接 `https://baby-new.pixellife.fun/api/v1` 并开启域名校验。联调本机后端时，构建时传入 `MINIPROGRAM_API_BASE_URL=http://localhost:3000/api/v1`，该构建会关闭域名校验。
4. 在 `apps/miniprogram/src` 修改代码，重新运行构建命令，再在开发者工具中编译。修改后端端口、API 前缀或联调目标时，构建时传入完整的 `MINIPROGRAM_API_BASE_URL`。构建脚本允许 `localhost` 和 `127.0.0.1` 使用 HTTP，其他主机使用 HTTPS。

#### 小程序真机与体验版联调

构建时指定手机可访问的 HTTPS API 地址，并在微信公众平台将该主机配置为 `request`、`uploadFile` 和 `downloadFile` 的合法域名。

```bash
WECHAT_APP_ID=wx你的AppID MINIPROGRAM_API_BASE_URL=https://baby.example.com/api/v1 pnpm build:miniprogram
```

测试 Web 扫码登录时，让网页和小程序连接同一个后端，并将后端的 `WECHAT_ENV_VERSION` 设为对应的小程序版本（开发版 `develop`、体验版 `trial`、正式版 `release`）。体验版联调先在微信开发者工具中上传，再设为体验版并扫描网页登录码。Web 的 HTTPS 部署启用 Secure Cookie。

#### 常用脚本

| 命令 | 说明 |
|---|---|
| `pnpm dev` | 启动前端（Vite） |
| `pnpm dev:backend` | 启动后端（watch 模式） |
| `pnpm build:frontend` | 构建 Web 前端 |
| `pnpm build:miniprogram` | 类型检查并构建微信小程序到 `apps/miniprogram/dist` |
| `pnpm test:miniprogram` | 构建并运行小程序冒烟测试 |
| `pnpm build:backend` | 构建后端 |
| `pnpm lint` | 全量 lint |
| `pnpm --filter @baby-record/backend prisma:studio` | Prisma 数据库可视化管理 |
| `pnpm --filter @baby-record/backend prisma:migrate` | 创建并应用迁移 |
| `pnpm --filter @baby-record/backend prisma:deploy` | 生产环境应用迁移 |

## 环境变量

### 后端（`apps/backend/.env`）

| 变量 | 默认 | 说明 |
|---|---|---|
| `DATABASE_HOST` / `DATABASE_PORT` / `DATABASE_NAME` / `DATABASE_USERNAME` / `DATABASE_PASSWORD` | — | 数据库连接参数（拼接为 `DATABASE_URL`） |
| `DATABASE_URL` | — | 完整连接串，填写则优先使用。密码含 `@` 需编码为 `%40` |
| `BABY_RECORD_DATABASE_URL` | — | 根 Compose 专用连接串。多服务共用环境配置时，此值优先于 `DATABASE_URL` 和分项参数 |
| `APP_PORT` | `3000` | 后端服务端口 |
| `NODE_ENV` | `development` | 运行环境 |
| `API_PREFIX` | `api/v1` | API 全局前缀 |
| `SWAGGER_PATH` | `docs` | Swagger 文档路径 |
| `WECHAT_APP_ID` | — | 微信小程序 AppID，两端使用同一个小程序账号 |
| `WECHAT_APP_SECRET` | — | 微信小程序 AppSecret，仅配置在服务端 |
| `WECHAT_EXPIRY_TEMPLATE_ID` | — | 开封物品到期提醒的一次性订阅消息模板 ID |
| `WECHAT_EXPIRY_NAME_KEY` | `thing1` | 模板中对应物品名称的字段 |
| `WECHAT_EXPIRY_TIME_KEY` | `time2` | 对应到期时间的字段，如 `time7`，仅日期字段使用 `dateN` |
| `WECHAT_ENV_VERSION` | `release` | 扫码打开的版本，可设为 `trial` 或 `develop` |
| `BABY_RECORD_SESSION_DAYS` | `30` | 登录状态有效天数，范围 1–365 |
| `BABY_RECORD_COOKIE_SECURE` | 生产环境默认 `true` | HTTPS 部署设为 `true`；直接使用 HTTP 时设为 `false` |
| `CORS_ORIGIN` | `http://localhost:5173` | 本地前端开发源，允许携带认证 Cookie |

### 疫苗接种提醒

网页和微信小程序在「我的 → 疫苗接种」按针次预约、改期或登记实际接种时间。「记录 → 添加记录」默认选择第一剂未接种的针次。首页保留下一剂的计划提示，推算日期不会自动成为门诊预约。

上线前应用 Prisma 迁移 `20261216000000_vaccination_preferences`。微信提醒偏好按账号和疫苗计划保存。主开关暂停时保留子项和未使用的授权。接种前 7 天、前 3 天按 `APP_TIME_ZONE` 的 09:00 发送，当日默认 08:00，可调整。只在目标分钟发送，不补发。改期会取消旧任务，未使用的同针次、同类型授权随新日期重新排期。已发送或结果未知的消息不会重复发送。

疫苗提醒默认共用微信「日程提醒」模板 571（`WECHAT_VACCINATION_SCHEDULE_TEMPLATE_ID`，设为空可关闭共用模板）。`date4` 为预约日期，`thing5` 为疫苗名称和针次，`time6` 为该次提醒的发送时刻，`thing2` 说明提醒类型和时间含义。预约只保存日期，门诊到诊时间请以实际预约为准。共用模板时，三个时点需分别授权。

如需覆盖共用模板，可为三个时点分别配置 `WECHAT_VACCINATION_7D_TEMPLATE_ID`、`WECHAT_VACCINATION_3D_TEMPLATE_ID`、`WECHAT_VACCINATION_0D_TEMPLATE_ID`。按所选微信模板配置相应前缀的 `NAME_KEY`（默认 thing1）、`DATE_KEY`（默认 date2，预约日期）、`NOTE_KEY`（默认 thing3）。可选的 `DOSE_KEY` 为独立针次字段，留空时将针次附在疫苗名称后。请使用符合数据类型的模板字段。消息跳转到对应宝宝的疫苗详情。

在小程序的提醒设置中授权。每次只为每个模板对应的一条提醒申请一次性授权，后续针次可继续点击「授权提醒」。网页可改偏好，无法申请微信授权。开关、授权记录与微信最终投递结果分别判断。


### 开封物品到期提醒

小程序「我的 → 记录配置 → 开封物品」按宝宝管理清单。按包装标注填写开封时间和保质期限，可使用小时、天或月。一天按 24 小时计算，按月计算时保留家庭时区的开封时刻，目标月份没有对应日期时取该月最后一天。已到期物品会在首页提示，移除物品后停止提醒。

要启用微信消息，请在该小程序的微信公众平台选择与业务类目相符的一次性订阅模板，把模板 ID、物品名称和到期时间的实际字段名填入上表对应的后端环境变量，并应用 Prisma 迁移、更新后端与小程序。成员可在物品卡片上点「设置提醒」，选择提前 3 天、提前 1 天或到期当天及发送时间，然后授权一次。提醒仅发给授权账号。尚未发送的提醒可调整时间。旧订阅仍在物品到期时发送，修改到期时间后需重新设置自定义提醒。后台每分钟扫描计划，服务重启后会补扫。投递结果不明确时，清单会显示「发送结果待确认」，允许用户重新授权。

### 前端（`apps/frontend/.env`）

| 变量 | 说明 |
|---|---|
| `VITE_API_BASE_URL` | 后端 API 地址，开发环境指向 `http://localhost:3000/api/v1`；生产构建内置为 `/api/v1`（同源，由 nginx 反代） |

## API 文档

- 全局前缀：`/api/v1`
- 统一响应格式：成功 `{ "code": 0, "message": "success", "data": {...} }`；失败附带 `details`。
- Swagger 文档：启动后访问 `/docs`（本地开发为 `http://localhost:3000/docs`，Docker 部署为 `http://localhost:8080/docs`）。

核心模块路由（详见 [docs/api-overview.md](./docs/api-overview.md)）：

| 模块 | 路径前缀 | 说明 |
|---|---|---|
| baby | `/babies` | 宝宝增改查（含年龄/月龄/天数计算） |
| user | `/users` | 记录人身份 |
| feeding | `/feedings` | 喂养 CRUD |
| diaper | `/diapers` | 换尿裤 CRUD |
| sleep | `/sleeps` | 睡眠 CRUD + `start` / `:id/end` 计时录入 |
| supplement | `/supplements` | 补剂 CRUD |
| temperature | `/temperatures` | 体温记录 |
| growth | `/growths` | 身高体重记录、趋势（同龄参考 P97/P3 + 区间百分比） |
| activity | `/activities` | 活动事件 CRUD |
| records | `/records` | 聚合查询（`daily` / `range`） |
| statistics | `/statistics` | 区间统计（today/7d/30d/custom） |
| dashboard | `/dashboard` | 仪表盘概览 |
| chart | `/charts` | 可视化图表数据 |
| auth | `/auth/wechat`、`/auth/web/*`、`/auth/status`、`/auth/logout` | 微信登录与 Web 扫码 |
| family | `/family/applications`、`/family/claim`、`/family/:babyId/members` | 申请、认领、审批与家庭成员 |

## 数据库设计

共 10 张核心/预留业务表。记录主键自增，宝宝主键为 16 位小写十六进制随机码，记录与配置通过外键 `baby_id` 级联关联；所有业务表保留 `creator_id`、`created_time`，关键查询字段建复合索引 `(baby_id, 业务时间)`。

| 表 | 关键字段 |
|---|---|
| `baby` | name, nickname, gender, birthday, birth_weight, birth_height, head_circumference, avatar |
| `user` | name, role（6 种家庭角色枚举） |
| `feeding` | feeding_time, feeding_type(母乳/奶粉/混合), amount_ml, duration_minutes |
| `diaper` | change_time, type(尿/便便/尿+便) |
| `sleep` | start_time, end_time, duration_minutes, sleep_type(白天/夜间) |
| `supplement` | name, amount, unit, take_time |
| `temperature` | measure_time, temperature |
| `activity` | event_type, event_time, description |
| `growth_record` | measure_time, weight, height, head_circumference（身高/体重记录，统计页成长趋势数据源） |
| `medical_record`（预留） | record_type, record_time, title |
| `ai_analysis`（预留） | analysis_type, period_start/end, input(JSON), result(JSON) |

ER 图见 [docs/er-diagram.md](./docs/er-diagram.md)，建表 SQL 见 [docs/schema.sql](./docs/schema.sql)。

## 清醒窗口与提醒规则

清醒窗口保存在 `apps/backend/src/config/wake-windows.json`，与业务计算代码分离。首页以最后一次已结束睡眠的 `endTime` 作为醒来时间：到达区间下限前显示绿色，到达下限后显示蓝色，超过区间上限显示红色；页面每 30 秒自动重算。

参考区间主要来自 [CHOC Children's Health：Babies and sleep](https://health.choc.org/babies-and-sleep-the-ultimate-guide/)；[Cleveland Clinic](https://health.clevelandclinic.org/wake-windows-by-age) 同时强调不同宝宝及同一宝宝每天的清醒窗口都可能不同，应结合打哈欠、揉眼、活动减少等困倦信号判断。此功能仅作日常参考，不能替代儿科医生建议。

### 验证方法

`pnpm test:miniprogram` 检查小程序包、页面注册、登录状态和宝宝切换。后端迁移与家庭权限测试使用独立 PostgreSQL，示例命令如下。

```bash
TEST_DATABASE_URL=postgresql://tester:password@127.0.0.1:5432/postgres pnpm --filter @baby-record/backend test:wechat-family
```


1. 不带 Cookie 请求 `GET /api/v1/babies`，应返回 HTTP 401。
2. 网页生成登录码后，用微信扫码核对确认码，再由当前浏览器兑换 HttpOnly Cookie。
3. 刷新或关闭后重新打开浏览器，应在有效期内保持登录；在“我的”点击退出后应回到登录页。
4. 修改最近一条睡眠的结束时间，分别模拟小于推荐下限、介于上下限、超过上限，首页圆点应依次为绿色、蓝色、红色，并在不刷新页面时自动切换。

## 相关文档

- [设计方案](./docs/design.md) — 设计原则、架构、技术栈、API 设计
- [API 接口总览](./docs/api-overview.md) — 全部接口清单
- [ER 图](./docs/er-diagram.md) — 数据库实体关系
- [Swagger 使用说明](./docs/swagger-usage.md) — 文档访问与调试
- [建表 SQL](./docs/schema.sql) — PostgreSQL DDL

---

## License

MIT
