const express = require('express');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const multer = require('multer');
const path = require('path');
const Database = require('better-sqlite3');
require('dotenv').config();

const app = express();

// ===== 설정 =====
const AI_MODEL = "gemini-3-flash-preview";
const PORT = 3009;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// ===== 데이터베이스 설정 =====
const db = new Database(path.join(__dirname, 'worship.db'));

// 테이블 생성
db.exec(`
    CREATE TABLE IF NOT EXISTS songs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        lyrics TEXT NOT NULL,
        backgroundType TEXT DEFAULT 'color',
        background TEXT DEFAULT '#000000',
        backgroundThumbnail TEXT,
        fontSize INTEGER DEFAULT 7,
        dimOpacity INTEGER DEFAULT 0,
        createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
        updatedAt TEXT DEFAULT CURRENT_TIMESTAMP
    )
`);

// Multer setup for handling file uploads in memory
const upload = multer({ storage: multer.memoryStorage() });

app.use(cors());
app.use(express.json({ limit: '50mb' })); // 이미지 Base64 저장을 위해 크기 증가
app.use(express.static(path.join(__dirname, '.')));

// Helper to extract Video ID - 다양한 YouTube URL 형식 지원
function getVideoId(url) {
    // youtu.be 형식 (공유 링크)
    let match = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    // youtube.com/watch?v= 형식
    match = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    // youtube.com/embed/ 형식
    match = url.match(/embed\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    return null;
}

// --- AI Handlers ---

// 악보 이미지에서 가사 추출
async function analyzeImageWithGemini(apiKey, buffer, mimeType) {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: AI_MODEL });

    const prompt = `당신은 악보 이미지에서 가사를 추출하는 전문가입니다.
이 악보 이미지를 보고 가사만 추출해주세요.

규칙:
1. 가사만 추출하세요 (코드, 악보 기호, 제목, 작곡가 등 제외)
2. 원래 언어 그대로 출력하세요 (한국어면 한국어로)
3. 가사를 2~4 마디를 한 줄로하고 2줄마다 빈 줄을 추가해주세요
4. 가사가 반복되는 부분도 그대로 포함해주세요
5. 마크다운 형식 사용하지 마세요`;

    const imagePart = {
        inlineData: {
            data: buffer.toString("base64"),
            mimeType: mimeType,
        },
    };

    const result = await model.generateContent([prompt, imagePart]);
    const response = await result.response;
    return response.text();
}

// 유튜브 영상 정보로 가사 생성 (영상 제목/설명 기반)
async function generateLyricsFromVideoInfo(apiKey, videoId) {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: AI_MODEL });

    // YouTube oEmbed API로 영상 제목 가져오기 (API 키 불필요)
    const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;

    let videoTitle = "";
    try {
        const response = await fetch(oembedUrl);
        if (response.ok) {
            const data = await response.json();
            videoTitle = data.title;
        } else {
            throw new Error(`oEmbed API error: ${response.status}`);
        }
    } catch (e) {
        console.error("Failed to fetch video info:", e);
        throw new Error("영상 정보를 가져올 수 없습니다. URL을 확인해주세요.");
    }

    if (!videoTitle) {
        throw new Error("영상 제목을 가져올 수 없습니다.");
    }

    console.log(`Video Title: ${videoTitle}`);

    const prompt = `당신은 한국 교회 찬양 가사 전문가입니다.

다음 유튜브 찬양 영상의 제목을 보고, 해당 찬양의 가사를 작성해주세요.

영상 제목: "${videoTitle}"

규칙:
1. 이 찬양의 실제 가사를 알고 있다면 그대로 작성해주세요
2. 모르는 경우, 제목과 일반적인 찬양 스타일을 참고하여 적절한 가사를 생성해주세요
3. 가사를 ppt로 보여줄 수 있도록 구분해주세요
4. 마크다운 형식 사용하지 마세요
5. 가사만 출력하세요 (설명 없이)

가사:`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    return response.text();
}

// --- API Endpoints ---

// ========== Song CRUD API ==========

// 모든 저장된 찬양 목록 조회
app.get('/api/songs', (req, res) => {
    try {
        const songs = db.prepare('SELECT id, title, backgroundType, createdAt, updatedAt FROM songs ORDER BY updatedAt DESC').all();
        res.json(songs);
    } catch (error) {
        console.error('Song list error:', error);
        res.status(500).json({ error: '목록을 불러오는데 실패했습니다.' });
    }
});

// 특정 찬양 상세 조회
app.get('/api/songs/:id', (req, res) => {
    try {
        const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id);
        if (!song) return res.status(404).json({ error: '찬양을 찾을 수 없습니다.' });

        // lyrics는 JSON 문자열이므로 파싱
        song.lyrics = JSON.parse(song.lyrics);
        res.json(song);
    } catch (error) {
        console.error('Song get error:', error);
        res.status(500).json({ error: '찬양을 불러오는데 실패했습니다.' });
    }
});

// 새 찬양 저장
app.post('/api/songs', (req, res) => {
    try {
        const { title, lyrics, backgroundType, background, backgroundThumbnail, fontSize, dimOpacity } = req.body;

        if (!title || !lyrics) {
            return res.status(400).json({ error: '제목과 가사는 필수입니다.' });
        }

        // 비디오 배경인 경우 blob URL은 저장 불가 - 썸네일만 저장
        let bgToSave = background;
        if (backgroundType === 'video') {
            bgToSave = '#000000'; // 비디오 URL은 저장 안 함
        }

        const stmt = db.prepare(`
            INSERT INTO songs (title, lyrics, backgroundType, background, backgroundThumbnail, fontSize, dimOpacity)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `);

        const result = stmt.run(
            title,
            JSON.stringify(lyrics),
            backgroundType || 'color',
            bgToSave || '#000000',
            backgroundThumbnail || null,
            fontSize || 7,
            dimOpacity || 0
        );

        res.json({ id: result.lastInsertRowid, message: '저장되었습니다.' });
    } catch (error) {
        console.error('Song save error:', error);
        res.status(500).json({ error: '저장에 실패했습니다.' });
    }
});

// 찬양 수정
app.put('/api/songs/:id', (req, res) => {
    try {
        const { title, lyrics, backgroundType, background, backgroundThumbnail, fontSize, dimOpacity } = req.body;

        let bgToSave = background;
        if (backgroundType === 'video') {
            bgToSave = '#000000';
        }

        const stmt = db.prepare(`
            UPDATE songs SET 
                title = ?, lyrics = ?, backgroundType = ?, background = ?, 
                backgroundThumbnail = ?, fontSize = ?, dimOpacity = ?,
                updatedAt = CURRENT_TIMESTAMP
            WHERE id = ?
        `);

        stmt.run(
            title,
            JSON.stringify(lyrics),
            backgroundType,
            bgToSave,
            backgroundThumbnail,
            fontSize,
            dimOpacity,
            req.params.id
        );

        res.json({ message: '수정되었습니다.' });
    } catch (error) {
        console.error('Song update error:', error);
        res.status(500).json({ error: '수정에 실패했습니다.' });
    }
});

// 찬양 삭제
app.delete('/api/songs/:id', (req, res) => {
    try {
        db.prepare('DELETE FROM songs WHERE id = ?').run(req.params.id);
        res.json({ message: '삭제되었습니다.' });
    } catch (error) {
        console.error('Song delete error:', error);
        res.status(500).json({ error: '삭제에 실패했습니다.' });
    }
});

// ========== AI API ==========

// 1. AI 악보 OCR
app.post('/api/ai/ocr', upload.single('image'), async (req, res) => {
    try {
        if (!GEMINI_API_KEY) {
            return res.status(500).json({ error: "서버에 API Key가 설정되지 않았습니다. .env 파일을 확인해주세요." });
        }
        if (!req.file) return res.status(400).json({ error: "이미지 파일이 필요합니다" });

        console.log("Processing OCR request...");
        console.log("File type:", req.file.mimetype);
        console.log("File size:", req.file.size);

        const text = await analyzeImageWithGemini(GEMINI_API_KEY, req.file.buffer, req.file.mimetype);
        res.json({ lyrics: text });
    } catch (error) {
        console.error("OCR Error:", error);
        res.status(500).json({ error: error.message || "AI 처리 중 오류가 발생했습니다" });
    }
});

// 2. AI 유튜브 가사 생성
app.post('/api/ai/youtube', async (req, res) => {
    try {
        const { url } = req.body;

        console.log("YouTube request URL:", url);

        if (!url) return res.status(400).json({ error: "URL이 필요합니다" });
        if (!GEMINI_API_KEY) {
            return res.status(500).json({ error: "서버에 API Key가 설정되지 않았습니다. .env 파일을 확인해주세요." });
        }

        const videoId = getVideoId(url);
        console.log("Extracted Video ID:", videoId);

        if (!videoId) return res.status(400).json({ error: "올바르지 않은 YouTube URL입니다" });

        console.log(`Processing YouTube request for video: ${videoId}`);

        // AI가 영상 제목을 기반으로 가사 생성
        const lyrics = await generateLyricsFromVideoInfo(GEMINI_API_KEY, videoId);

        res.json({ lyrics });

    } catch (error) {
        console.error("YouTube AI Error:", error);
        res.status(500).json({ error: error.message || "AI 처리 중 오류가 발생했습니다" });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running at http://localhost:${PORT}`);
});
