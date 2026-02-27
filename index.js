require('dotenv').config();
const express = require('express');
const line = require('@line/bot-sdk');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// --- 設定區 ---
const config = {
  channelAccessToken: process.env.CHANNEL_ACCESS_TOKEN,
  channelSecret: process.env.CHANNEL_SECRET,
};

// 初始化 Gemini (使用 2.5-flash)
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({
  model: "gemini-2.5-flash",
  systemInstruction: "你是一位綠川生態專家，請辨識圖片生物並嚴格以 JSON 格式回傳：common_name, scientific_name, is_luchuan_native (布林值), fun_fact, flex_color (代表色 Hex Code)",
  generationConfig: { responseMimeType: "application/json" }
});

const client = new line.Client(config);
const app = express();

// --- 路由 ---
app.post('/callback', line.middleware(config), (req, res) => {
  Promise.all(req.body.events.map(handleEvent))
    .then((result) => res.json(result))
    .catch((err) => {
      console.error(err);
      res.status(500).end();
    });
});

// --- 主要邏輯 ---
async function handleEvent(event) {
  // 處理文字訊息
  if (event.type === 'message' && event.message.type === 'text') {
    const userMessage = event.message.text.trim();
    if (userMessage === '辨識物種') {
      return client.replyMessage(event.replyToken, {
        type: 'text',
        text: '🔍 沒問題！請上傳一張您想辨識的動植物照片，我會為您分析。'
      });
    }
    return client.replyMessage(event.replyToken, { type: 'text', text: '請點選選單或傳送照片' });
  }

  // 處理圖片訊息
  if (event.type === 'message' && event.message.type === 'image') {
    try {
      // 1. 下載圖片並轉為 Base64
      const stream = await client.getMessageContent(event.message.id);
      const base64Image = await streamToBase64(stream);

      // 2. 呼叫 Gemini
      const prompt = "請辨識這張圖片中的生物。";
      const result = await model.generateContent([
        prompt,
        { inlineData: { data: base64Image, mimeType: "image/jpeg" } }
      ]);

      const response = await result.response;
      const data = JSON.parse(response.text());

      // 3. 回覆結果 (這裡建議用 Flex Message，若要簡單測試可用文字)
      return client.replyMessage(event.replyToken, {
        type: 'text',
        text: `🌿 辨識結果：${data.common_name}\n` +
              `🧬 學名：${data.scientific_name}\n` +
              `📍 綠川原生：${data.is_luchuan_native ? '是 ✅' : '否 ❌'}\n\n` +
              `💡 小知識：${data.fun_fact}`
      });

    } catch (error) {
      console.error('辨識失敗:', error);
      return client.replyMessage(event.replyToken, { type: 'text', text: '抱歉，我現在無法辨識這張圖片，請稍後再試。' });
    }
  }

  // 其他不處理的訊息
  return Promise.resolve(null);
}

// --- 輔助工具：將 Stream 轉為 Base64 ---
function streamToBase64(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => {
      const buffer = Buffer.concat(chunks);
      resolve(buffer.toString('base64'));
    });
    stream.on('error', (err) => reject(err));
  });
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Bot is running on port ${PORT}`));