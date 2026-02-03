export const deepseekService = {
  apiKey: 'YOUR_DEEPSEEK_API_KEY', // 用户需要在此填入 API Key
  
  async chat(message: string): Promise<string> {
    if (!this.apiKey) {
      console.warn('DeepSeek API Key is missing');
      return '请配置 API Key';
    }

    try {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: [
            { role: 'system', content: '你的名字是小柏学姐，你是一个人工智能桌面机器人。请用中文回复，字数严格控制在20字以内。' },
            { role: 'user', content: message }
          ],
          stream: false // 暂时使用非流式，简单处理，如果需要流式再改
        })
      });

      const data = await response.json();
      if (data.choices && data.choices.length > 0) {
        return data.choices[0].message.content;
      }
      return '无回复';
    } catch (error) {
      console.error('DeepSeek API Error:', error);
      return 'API 请求失败';
    }
  },

  // 流式请求实现
  async streamChat(message: string, onToken: (token: string) => void, onComplete: () => void) {
      if (!this.apiKey) {
        onToken('请配置 API Key');
        onComplete();
        return;
      }
  
      try {
        // 注意：React Native 的 fetch 不直接支持流式读取 body，
        // 需要使用 XMLHttpRequest 或第三方库 (如 axios + adapter, 或 react-native-fetch-api 补丁)
        // 但在新版 RN 中 fetch 可能支持 text() 流，或者使用 XMLHttpRequest
        // 这里为了兼容性，使用 XMLHttpRequest
        
        const xhr = new XMLHttpRequest();
        xhr.open('POST', 'https://api.deepseek.com/chat/completions');
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.setRequestHeader('Authorization', `Bearer ${this.apiKey}`);
        xhr.setRequestHeader('Accept', 'text/event-stream'); // 关键
  
        let lastIndex = 0;
  
        xhr.onprogress = () => {
            const response = xhr.responseText;
            const chunk = response.substring(lastIndex);
            lastIndex = response.length;
  
            // 解析 SSE 格式
            const lines = chunk.split('\n');
            for (const line of lines) {
                if (line.startsWith('data: ')) {
                    const dataStr = line.slice(6);
                    if (dataStr === '[DONE]') continue;
                    try {
                        const data = JSON.parse(dataStr);
                        const content = data.choices[0]?.delta?.content || '';
                        if (content) {
                            onToken(content);
                        }
                    } catch (e) {
                        // ignore parse error for partial lines
                    }
                }
            }
        };
  
        xhr.onload = () => {
            onComplete();
        };
  
        xhr.onerror = () => {
            onToken(' 网络错误');
            onComplete();
        };
  
        xhr.send(JSON.stringify({
            model: 'deepseek-chat',
            messages: [
              { role: 'system', content: '你的名字是小柏学姐，你是一个人工智能桌面机器人。请用中文回复，字数严格控制在20字以内。' },
              { role: 'user', content: message }
            ],
            stream: true
        }));
  
      } catch (error) {
        console.error('DeepSeek Stream Error:', error);
        onToken('请求失败');
        onComplete();
      }
    }
};
