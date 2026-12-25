// 构建前数据更新脚本（紧凑 JSON 输出，显著降低首屏传输体积）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_URL = process.env.API_URL || "https://chuanjiabao.cuijunyu.win:3001/api/data";
const LOCAL_DATA_PATH = path.join(__dirname, "public", "data", "data.json");

function saveCompactJson(data) {
    const publicDataDir = path.dirname(LOCAL_DATA_PATH);
    if (!fs.existsSync(publicDataDir)) {
        fs.mkdirSync(publicDataDir, { recursive: true });
    }
    const jsonData = JSON.stringify(data);
    fs.writeFileSync(LOCAL_DATA_PATH, jsonData, "utf8");
    const sizeMB = (Buffer.byteLength(jsonData, "utf8") / (1024 * 1024)).toFixed(2);
    console.log(`数据已紧凑保存至: ${LOCAL_DATA_PATH} (${sizeMB} MB)`);
}

async function compactExistingLocal() {
    if (!fs.existsSync(LOCAL_DATA_PATH)) {
        throw new Error(`本地数据文件不存在: ${LOCAL_DATA_PATH}`);
    }
    const before = fs.statSync(LOCAL_DATA_PATH).size;
    const raw = JSON.parse(fs.readFileSync(LOCAL_DATA_PATH, "utf8"));
    saveCompactJson(raw);
    const after = fs.statSync(LOCAL_DATA_PATH).size;
    console.log(
        `压缩完成: ${(before / 1024 / 1024).toFixed(2)} MB -> ${(after / 1024 / 1024).toFixed(2)} MB (减少 ${(((before - after) / before) * 100).toFixed(1)}%)`,
    );
}

async function updateLocalData() {
    console.log("开始更新本地数据...");
    try {
        console.log(`正在从 ${API_URL} 获取数据...`);
        const response = await fetch(API_URL, { signal: AbortSignal.timeout(15000) });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const data = await response.json();
        if (!data || !Array.isArray(data.columns) || !Array.isArray(data.data)) {
            throw new Error("API 返回数据格式错误");
        }
        console.log(`获取到 ${data.data.length} 条数据记录`);
        saveCompactJson(data);
        return true;
    } catch (error) {
        console.error("更新本地数据失败:", error.message);
        if (fs.existsSync(LOCAL_DATA_PATH)) {
            console.log("使用现有的本地数据继续构建...");
            return true;
        }
        console.error("没有可用的本地数据，构建可能失败");
        return false;
    }
}

async function main() {
    if (process.argv.includes("--compact-local")) {
        await compactExistingLocal();
        return;
    }
    const ok = await updateLocalData();
    if (!ok) process.exit(1);
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
