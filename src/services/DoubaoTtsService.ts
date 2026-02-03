import { EventEmitter } from 'events';
import { Buffer } from 'buffer';
import { DOUBAO_CONFIG } from '../config/DoubaoConfig';
import RNFS from 'react-native-fs';
import Sound from 'react-native-sound';

// 定义事件类型
interface TtsEvents {
  'connected': () => void;
  'disconnected': () => void;
  'error': (error: string) => void;
  'audio_saved': (path: string) => void; // 音频文件保存完成
  'playback_start': () => void;
  'playback_stop': () => void;
  'debug': (info: string) => void;
}

class DoubaoTtsService extends EventEmitter {
  private readonly APPID = DOUBAO_CONFIG.APPID;
  private readonly ACCESS_TOKEN = DOUBAO_CONFIG.ACCESS_TOKEN;
  private readonly WS_URL = DOUBAO_CONFIG.TTS_WS_URL;
  private readonly RESOURCE_ID = DOUBAO_CONFIG.TTS_RESOURCE_ID;
  private readonly VOICE_TYPE = DOUBAO_CONFIG.TTS_VOICE_TYPE;

  private playbackQueue: string[] = [];
  private isPlayingAudio = false;

  constructor() {
    super();
    // Enable playback in silence mode
    Sound.setCategory('Playback');
  }

  private generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  // 公共接口：合成并播放（支持并发调用，自动排队播放）
  public async speak(text: string) {
      if (!text) return;
      
      this.emit('debug', `TTS Queueing: ${text}`);
      
      // 启动合成任务 (不阻塞后续逻辑，合成完自动进队列)
      this.synthesize(text).then(path => {
          if (path) {
              this.enqueueAudio(path);
          }
      }).catch(err => {
          this.emit('error', `Synthesis Failed: ${err}`);
      });
  }
  
  // 停止所有播放和清空队列
  public stop() {
      this.playbackQueue = [];
      this.isPlayingAudio = false;
      this.emit('playback_stop');
      // TODO: Stop current sound? Sound instance is local in playAudio... 
      // We need to track current sound instance to stop it.
      // For now, simple queue clear.
  }

  private enqueueAudio(path: string) {
      this.playbackQueue.push(path);
      this.processQueue();
  }

  private processQueue() {
      if (this.isPlayingAudio || this.playbackQueue.length === 0) return;
      
      const path = this.playbackQueue.shift();
      if (path) {
          this.playAudio(path);
      }
  }

  private synthesize(text: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const reqid = this.generateUUID();
        const audioChunks: Buffer[] = [];
        let ws: WebSocket | null = new WebSocket(this.WS_URL, null, {
            headers: {
                'Authorization': `Bearer; ${this.ACCESS_TOKEN}`
            }
        });
        ws.binaryType = 'arraybuffer';

        const cleanup = () => {
            if (ws) {
                try { ws.close(); } catch(e) {}
                ws = null;
            }
        };

        ws.onopen = () => {
            this.emit('debug', `TTS Start Synthesis: ${text.substring(0, 10)}...`);
            
            const requestPayload = {
                app: {
                    appid: this.APPID,
                    token: this.ACCESS_TOKEN,
                    cluster: DOUBAO_CONFIG.TTS_CLUSTER
                },
                user: {
                    uid: DOUBAO_CONFIG.UID
                },
                audio: {
                    voice_type: this.VOICE_TYPE,
                    encoding: "mp3",
                    rate: 24000,
                    speed: 10,
                    volume: 10,
                    pitch: 10
                },
                request: {
                    reqid: reqid,
                    text: text,
                    text_type: "plain",
                    operation: "submit"
                }
            };
            
            // Send Request
            const payloadStr = JSON.stringify(requestPayload);
            const payloadBuffer = Buffer.from(payloadStr, 'utf-8');
            
            // V1 Binary Frame Construction
            const headerBuffer = Buffer.alloc(4);
            headerBuffer[0] = (0b0001 << 4) | 1; // Version 1, Header Size 1
            headerBuffer[1] = (0b0001 << 4) | 0; // MsgType 1 (Full Client Request), Flags 0
            headerBuffer[2] = (0b0001 << 4) | 0; // JSON Serialization
            headerBuffer[3] = 0x00;
            
            const sizeBuffer = Buffer.alloc(4);
            sizeBuffer.writeUInt32BE(payloadBuffer.length, 0);
            
            const frame = Buffer.concat([headerBuffer, sizeBuffer, payloadBuffer]);
            ws?.send(frame);
        };

        ws.onmessage = (e) => {
            try {
                if (e.data instanceof ArrayBuffer) {
                    const buf = Buffer.from(e.data as ArrayBuffer);
                    
                    // Parse Header
                    const headerSize = (buf[0] & 0xF) * 4;
                    const msgType = (buf[1] >> 4) & 0xF;
                    const flags = buf[1] & 0xF;
                    
                    if (msgType === 0xB) { // Audio Data
                        let seqSize = ((flags & 0x1) === 1) ? 4 : 0;
                        const sizeOffset = headerSize + seqSize;
                        
                        if (buf.length >= sizeOffset + 4) {
                            const payloadSize = buf.readUInt32BE(sizeOffset);
                            const payloadOffset = sizeOffset + 4;
                            
                            if (buf.length >= payloadOffset + payloadSize) {
                                const audioData = buf.slice(payloadOffset, payloadOffset + payloadSize);
                                audioChunks.push(audioData);
                                
                                // Check Last Packet
                                if ((flags & 0x2) !== 0) {
                                    // Finish
                                    const totalBuffer = Buffer.concat(audioChunks);
                                    const fileName = `tts_${Date.now()}_${Math.random().toString(36).substring(7)}.mp3`;
                                    const path = `${RNFS.DocumentDirectoryPath}/${fileName}`;
                                    
                                    RNFS.writeFile(path, totalBuffer.toString('base64'), 'base64')
                                        .then(() => {
                                            this.emit('debug', `TTS Synthesized: ${path}`);
                                            resolve(path);
                                            cleanup();
                                        })
                                        .catch(err => {
                                            reject(err);
                                            cleanup();
                                        });
                                }
                            }
                        }
                    } else if (msgType === 0xF) { // Error
                         // Handle error (simplified)
                         console.error('TTS Server Error Frame');
                    }
                }
            } catch (error) {
                console.error('TTS Message Error:', error);
                // Don't reject immediately, maybe partial audio? No, usually fatal.
            }
        };

        ws.onerror = (e) => {
            console.error('TTS WS Error:', e.message);
            reject(new Error(e.message));
            cleanup();
        };

        ws.onclose = (e) => {
             // If closed without resolving (and not error), check if we have chunks?
             // Usually onmessage handles the last packet.
        };
    });
  }

  private playAudio(path: string) {
      this.isPlayingAudio = true;
      this.emit('playback_start');
      
      const sound = new Sound(path, '', (error) => {
          if (error) {
              console.error('Play Audio Failed:', error);
              this.isPlayingAudio = false;
              this.emit('playback_stop'); // Even on error, notify stop
              this.processQueue(); // Try next
              return;
          }
          
          sound.play((success) => {
              this.isPlayingAudio = false;
              sound.release();
              
              // Cleanup file
              RNFS.unlink(path).catch(() => {});
              
              if (this.playbackQueue.length === 0) {
                  this.emit('playback_stop');
              }
              
              // Next
              this.processQueue();
          });
      });
  }

  // 移除旧的方法
  /*
  private processBinaryFrame(buf: Buffer) { ... }
  private async finishSynthesis() { ... }
  private sendJsonFrame(jsonObj: any) { ... }
  private sendBinaryFrame(...) { ... }
  */
}

export const doubaoTtsService = new DoubaoTtsService();
