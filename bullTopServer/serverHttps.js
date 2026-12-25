const express = require("express");
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const crypto = require("crypto");
const csv = require("csv-parser");
const cors = require("cors");
const compression = require("compression");

const app = express();
const port = Number(process.env.PORT || 3001);
const csvFilePath = process.env.CSV_PATH
    ? path.resolve(process.env.CSV_PATH)
    : path.join(__dirname, "data", "逃顶指数.csv");

const sslKeyPath = process.env.SSL_KEY_PATH || "/root/ygkkkca/private.key";
const sslCertPath = process.env.SSL_CERT_PATH || "/root/ygkkkca/cert.crt";

let accessCount = 0;
const startTime = new Date();

// Pre-serialized cache state
let cache = {
    count: 0,
    payloadBuffer: null,
    etag: null,
    updatedAt: null,
};

function getClientIP(req) {
    const raw =
        req.headers["x-forwarded-for"] ||
        req.headers["x-real-ip"] ||
        req.socket.remoteAddress ||
        "未知IP";
    return String(raw).split(",")[0].trim();
}

function formatTime(date) {
    return date.toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });
}

// Enable gzip/brotli compression and CORS
app.use(compression());
app.use(
    cors({
        exposedHeaders: ["ETag"],
    }),
);

// Concise structured access logger
app.use((req, res, next) => {
    accessCount++;
    const reqStart = Date.now();
    res.on("finish", () => {
        const ms = Date.now() - reqStart;
        console.log(
            `[${formatTime(new Date())}] #${accessCount} ${getClientIP(req)} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`,
        );
    });
    next();
});

function readCsvRows(filePath) {
    return new Promise((resolve, reject) => {
        const results = [];
        fs.createReadStream(filePath)
            .pipe(csv())
            .on("data", row => results.push(row))
            .on("end", () => resolve(results))
            .on("error", reject);
    });
}

async function loadDataAndCache() {
    try {
        console.log(`正在加载 CSV 数据并建立预序列化缓存: ${csvFilePath}`);
        const rows = await readCsvRows(csvFilePath);
        if (rows.length === 0) {
            throw new Error("CSV 文件为空");
        }

        const columns = Object.keys(rows[0]).map(col =>
            col.replace(/^\uFEFF/, "").trim(),
        );
        const rawKeys = Object.keys(rows[0]);
        const data = rows.map(row => rawKeys.map(k => row[k]));

        const payloadJson = JSON.stringify({
            status: "success",
            columns,
            data,
            count: rows.length,
        });
        const payloadBuffer = Buffer.from(payloadJson, "utf8");
        const etag = `"${crypto.createHash("sha1").update(payloadBuffer).digest("hex").slice(0, 16)}"`;

        cache = {
            count: rows.length,
            payloadBuffer,
            etag,
            updatedAt: new Date().toISOString(),
        };

        console.log(
            `缓存构建完成：${rows.length} 条记录，原始 ${(payloadBuffer.length / 1024 / 1024).toFixed(2)} MB，ETag=${etag}`,
        );
    } catch (error) {
        console.error("加载 CSV 文件失败:", error.message);
    }
}

// Watch CSV changes for hot reload without restarting server
let watchTimer = null;
function watchCsvFile() {
    const dir = path.dirname(csvFilePath);
    const filename = path.basename(csvFilePath);
    if (!fs.existsSync(dir)) return;

    try {
        fs.watch(dir, (_eventType, changed) => {
            if (changed && changed !== filename) return;
            clearTimeout(watchTimer);
            watchTimer = setTimeout(() => {
                console.log("检测到 CSV 文件变更，正在热重载缓存...");
                void loadDataAndCache();
            }, 600);
        });
        console.log(`已开启 CSV 文件热重载监听: ${csvFilePath}`);
    } catch (err) {
        console.warn("无法开启文件监听:", err.message);
    }
}

app.get("/api/data", (req, res) => {
    if (!cache.payloadBuffer || !cache.etag) {
        return res.status(503).json({
            status: "error",
            message: "服务器数据尚未就绪，请稍后重试",
        });
    }

    res.setHeader("ETag", cache.etag);
    res.setHeader("Cache-Control", "public, max-age=60, must-revalidate");

    if (req.headers["if-none-match"] === cache.etag) {
        return res.status(304).end();
    }

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.send(cache.payloadBuffer);
});

app.get("/api/stats", (_req, res) => {
    const uptimeMs = Date.now() - startTime.getTime();
    const hours = Math.floor(uptimeMs / 3_600_000);
    const minutes = Math.floor((uptimeMs % 3_600_000) / 60_000);
    const seconds = Math.floor((uptimeMs % 60_000) / 1000);

    res.json({
        status: "success",
        stats: {
            totalAccess: accessCount,
            startTime: formatTime(startTime),
            uptime: `${hours}小时${minutes}分${seconds}秒`,
            serverTime: formatTime(new Date()),
            cachedDataCount: cache.count,
            cachedDataUpdatedAt: cache.updatedAt,
            cachedDataAvailable: cache.count > 0,
            etag: cache.etag,
        },
    });
});

app.get("/health", (_req, res) => {
    res.json({
        status: cache.count > 0 ? "healthy" : "degraded",
        timestamp: new Date().toISOString(),
        uptimeMs: Date.now() - startTime.getTime(),
        accessCount,
        dataCached: cache.count > 0,
        cachedCount: cache.count,
    });
});

function createServer() {
    const forceHttps = process.env.USE_HTTPS === "true";
    const forceHttp = process.env.USE_HTTPS === "false";
    const hasCerts = fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath);

    if (!forceHttp && (forceHttps || hasCerts)) {
        const httpsOptions = {
            key: fs.readFileSync(sslKeyPath),
            cert: fs.readFileSync(sslCertPath),
        };
        return {
            protocol: "https",
            server: https.createServer(httpsOptions, app),
        };
    }

    return {
        protocol: "http",
        server: http.createServer(app),
    };
}

loadDataAndCache().then(() => {
    watchCsvFile();
    const { protocol, server } = createServer();
    server.listen(port, () => {
        console.log(`🚀 ${protocol.toUpperCase()} 服务器已启动`);
        console.log(`📡 数据 API: ${protocol}://localhost:${port}/api/data`);
        console.log(`💚 健康检查: ${protocol}://localhost:${port}/health`);
        console.log(`📈 统计信息: ${protocol}://localhost:${port}/api/stats`);
    });
});
