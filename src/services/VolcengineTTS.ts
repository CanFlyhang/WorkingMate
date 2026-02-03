import RNFS from 'react-native-fs';
import Sound from 'react-native-sound';
import { VOLCENGINE_CONFIG } from '../config';

// Enable playback in silence mode
Sound.setCategory('Playback');

export const playWelcomeTTS = async () => {
  if (!VOLCENGINE_CONFIG.APPID || !VOLCENGINE_CONFIG.TOKEN) {
    console.warn('Volcengine APPID or TOKEN is missing in src/config/index.ts');
    return;
  }

  const url = 'https://openspeech.bytedance.com/api/v1/tts';
  const requestBody = {
    app: {
      appid: VOLCENGINE_CONFIG.APPID,
      token: VOLCENGINE_CONFIG.TOKEN,
      cluster: VOLCENGINE_CONFIG.CLUSTER
    },
    user: {
      uid: VOLCENGINE_CONFIG.UID
    },
    audio: {
      voice_type: VOLCENGINE_CONFIG.VOICE_TYPE,
      encoding: 'mp3',
      speed: 10,
      volume: 10,
      pitch: 10
    },
    request: {
      reqid: Date.now().toString(),
      text: '你好啊，我的鸡腿航',
      text_type: 'plain',
      operation: 'query'
    }
  };

  try {
    console.log('Requesting TTS from Volcengine...');
    // 使用 fetch 替代 axios 以避免 React Native 中的模块解析问题
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer; ${VOLCENGINE_CONFIG.TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(requestBody)
    });

    const data = await response.json();

    if (data && data.data) {
      const audioBase64 = data.data;
      const path = `${RNFS.DocumentDirectoryPath}/welcome_tts.mp3`;
      
      // Write base64 to file
      await RNFS.writeFile(path, audioBase64, 'base64');
      console.log('TTS audio saved to:', path);
      
      // Play sound
      const sound = new Sound(path, '', (error) => {
        if (error) {
          console.error('Failed to load sound', error);
          return;
        }
        sound.play((success) => {
          if (!success) {
            console.error('Playback failed');
          }
          sound.release();
        });
      });
    } else {
      console.error('TTS API Error:', data);
    }
  } catch (error) {
    console.error('TTS Request Failed:', error);
  }
};
