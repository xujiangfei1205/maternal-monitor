# Maternal Monitor

孕期费用和血糖记录应用，面向 Cloudflare Pages + D1 部署。

## 功能

- 手机号或邮箱注册、登录、退出
- HttpOnly Cookie 登录态
- 孕期费用记录、分类统计、日期范围统计
- 血糖记录，支持空腹、餐后一小时、餐后两小时、餐后三小时
- 支持上午、中午、晚上、睡前时段
- 支持当天、本周、本月、自定义日期范围查询

## 本地运行

```bash
npm install
npm run build
npx wrangler d1 execute maternal_monitor --local --persist-to .wrangler/state --file=./schema.sql
npx wrangler pages dev dist --port 8788 --persist-to .wrangler/state
```

打开：

```text
http://127.0.0.1:8788
```

## Cloudflare 部署

1. 创建 D1 数据库：

```bash
npx wrangler d1 create maternal_monitor
```

2. 将返回的 `database_id` 写入 `wrangler.toml`。

3. 初始化远程数据库：

```bash
npx wrangler d1 execute maternal_monitor --remote --file=./schema.sql
```

4. 在 Cloudflare Pages 中连接仓库，构建命令填写：

```bash
npm run build
```

5. 构建输出目录填写：

```text
dist
```

6. 在 Pages 项目中绑定 D1：

```text
变量名：DB
数据库：maternal_monitor
```
