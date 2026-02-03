import LiveAudioStream from 'react-native-live-audio-stream';
import { EventEmitter } from 'events';
import { Buffer } from 'buffer';

// 定义事件类型
interface AsrEvents {
  'text': (text: string) => void;
  'error': (error: string) => void;
  'connected': () => void;
  'disconnected': () => void;
  'volume': (volume: number) => void;
  'debug': (info: string) => void;
}

import { DOUBAO_CONFIG } from '../config/DoubaoConfig';

class DoubaoAsrService extends EventEmitter {
  private ws: WebSocket | null = null;
  private isRecording: boolean = false;
  
  // ==========================================
  // 请在此处配置您的火山引擎应用信息
  // ==========================================
  private readonly APPID = DOUBAO_CONFIG.APPID;
  private readonly ACCESS_TOKEN = DOUBAO_CONFIG.ACCESS_TOKEN; 
  private readonly RESOURCE_ID = DOUBAO_CONFIG.ASR_RESOURCE_ID; 
  private readonly UID = DOUBAO_CONFIG.UID;
  
  // VAD Configuration
  private readonly VAD_THRESHOLD = 0.05; // 声音阈值 (0-1)
  private readonly SILENCE_TIMEOUT = 1500; // 静音检测超时 (ms)
  private lastSpeechTime = 0;
  private isSpeaking = false;
  
  // V3 API URL for Big Model
  private readonly WS_URL = DOUBAO_CONFIG.ASR_WS_URL;
  // private readonly RESOURCE_ID = 'volc.bigasr.sauc.duration'; 

  constructor() {
    super();
    this.initAudioStream();
  }

  private initAudioStream() {
    const options = {
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      audioSource: 6,
      bufferSize: 4096
    };
    
    LiveAudioStream.init(options);
    
    LiveAudioStream.on('data', (data: string) => {
      this.processAudio(data);
    });
  }

  private processAudio(base64Data: string) {
    const buffer = Buffer.from(base64Data, 'base64');
    
    // 1. Calculate Volume (RMS)
    let sumSquares = 0;
    // Process 16-bit samples
    for (let i = 0; i < buffer.length; i += 2) {
      const sample = buffer.readInt16LE(i);
      // Normalize to 0-1
      const normalized = sample / 32768.0;
      sumSquares += normalized * normalized;
    }
    const rms = Math.sqrt(sumSquares / (buffer.length / 2));
    this.emit('volume', rms);

    // 2. Simple VAD & Sending Logic
    // 这里我们依然实时发送，因为 "唤醒词" 需要连续流
    // 如果需要 "录音->停止->发送" 的逻辑，可以根据 isSpeaking 状态来决定是否发送
    // 但目前为了兼容唤醒词，我们保持实时发送，但用 VAD 来辅助视觉
    
    if (rms > this.VAD_THRESHOLD) {
      this.lastSpeechTime = Date.now();
      if (!this.isSpeaking) {
        this.isSpeaking = true;
        // console.log('Speech started');
      }
    } else {
      if (this.isSpeaking && (Date.now() - this.lastSpeechTime > this.SILENCE_TIMEOUT)) {
        this.isSpeaking = false;
        // console.log('Speech ended');
      }
    }

    this.sendAudioChunk(buffer);
  }

  public start() {
    if (this.isRecording) return;
    
    // 安全检查
    if (!this.APPID || !this.ACCESS_TOKEN) {
      this.emit('error', 'AppID or Access Token is missing');
      return;
    }
    
    if (this.ACCESS_TOKEN.startsWith('AKLT')) {
      this.emit('debug', '⚠️ 检测到 Access Key (AK)，请使用 Access Token！');
      this.emit('debug', '请前往控制台 -> 语音技术 -> 开发指南 -> 获取 Access Token');
    }

    try {
      this.connectWebSocket();
      LiveAudioStream.start();
      this.isRecording = true;
      console.log('DoubaoASR: Started recording');
    } catch (e: any) {
      this.emit('error', 'Failed to start recording: ' + e.message);
    }
  }

  public stop() {
    if (!this.isRecording) return;
    
    try {
      LiveAudioStream.stop();
      this.isRecording = false;
      this.closeWebSocket();
      console.log('DoubaoASR: Stopped recording');
    } catch (e: any) {
      this.emit('error', 'Failed to stop recording: ' + e.message);
    }
  }

  private generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  private connectWebSocket() {
    if (this.ws) {
      this.ws.close();
    }

    const reqid = this.generateUUID();
    // V3 API 不需要 URL 参数鉴权，主要依赖 Header
    // 但为了兼容性，保留基本参数
    const url = this.WS_URL;
    console.log('DoubaoASR: Connecting to ' + url);
    this.emit('debug', `Connecting to: ${url}`);

    // V3 API 鉴权 Headers
    // X-Api-App-Key: APPID
    // X-Api-Access-Key: AccessToken
    // X-Api-Resource-Id: ResourceId
    // X-Api-Request-Id: RequestId
    this.ws = new WebSocket(url, null, {
        headers: {
            'X-Api-App-Key': this.APPID,
            'X-Api-Access-Key': this.ACCESS_TOKEN,
            'X-Api-Resource-Id': this.RESOURCE_ID,
            'X-Api-Request-Id': reqid,
            'X-Api-Connect-Id': reqid // 官方文档推荐添加 Connect-Id 用于链路追踪
        }
    });
    this.ws.binaryType = 'arraybuffer'; 

    this.ws.onopen = () => {
      console.log('DoubaoASR: WebSocket connected');
      this.emit('connected');
      
      // V3 Start Payload (Corrected Structure based on official example)
      const startPayload = {
        user: {
          uid: this.UID
        },
        audio: {
          format: 'pcm',
          rate: 16000,
          bits: 16,
          channel: 1,
          language: 'zh-CN', // V3 requires language in audio or request
          codec: 'raw' // added for compatibility
        },
        request: {
          model_name: 'bigmodel', // Critical for Big Model
          reqid: reqid,
          workflow: 'audio_in,resample,partition,vad,asr,punctuation,text_out',
          sequence: 1,
          result_type: 'full',
          show_language: false,
          show_utterance: true,
        }
      };
      
      this.sendBinaryFrame(
        0b0001, // Message Type: Full Client Request
        0b0000, // Flags: No sequence number
        0b0001, // Serialization: JSON
        JSON.stringify(startPayload)
      );
      
      this.emit('debug', `Sending Start (V2 Binary): ${JSON.stringify(startPayload)}`);
    };

    this.ws.onmessage = (e) => {
      try {
        let msgData: any;
        
        if (typeof e.data === 'string') {
          // 文本消息
          // 特殊情况：RN 可能将二进制数据作为字符串（Binary String）传递
          // 如果字符串以特定字节开头，尝试作为 Buffer 处理
          // V1/V2 Protocol Header (0x11 = Ver1, HSize4)
          if (e.data.charCodeAt(0) === 0x11) {
             this.emit('debug', `Received Binary-as-String, converting...`);
             const buf = Buffer.from(e.data, 'binary'); // binary string to buffer
             this.processBinaryFrame(buf);
             return;
          }

          try {
            msgData = JSON.parse(e.data);
            this.emit('debug', `Received Text: ${e.data}`);
          } catch {
            // 如果 JSON 解析失败，可能是被截断的二进制数据
            this.emit('debug', `Received Non-JSON Text: ${e.data.substring(0, 100)}...`);
            return;
          }
        } else {
           // 二进制消息处理
           const buf = Buffer.from(e.data as ArrayBuffer);
           this.processBinaryFrame(buf);
           return; 
        }

        // 统一处理 msgData (JSON 对象)
        if (msgData.code !== 1000 && msgData.message !== 'Success') {
           // 忽略一些非致命的 code，或者显示错误
           // code: 1000 = Success
           this.emit('debug', `Server Msg: ${msgData.message} (${msgData.code})`);
        }
        
        // 提取识别文本
        if (msgData.result && msgData.result.text) {
          this.emit('text', msgData.result.text);
        }
        
      } catch (err) {
        console.log('OnMessage Error:', err);
        this.emit('debug', `Processing Error: ${err}`);
      }
    };

    this.ws.onerror = (e) => {
      console.error('DoubaoASR: WebSocket error', e);
      // 防止无监听器时崩溃
      if (this.listenerCount('error') > 0) {
        this.emit('error', `WebSocket Error: ${e.message || 'Unknown'}`);
      } else {
        this.emit('debug', `WebSocket Error (No Listener): ${e.message || 'Unknown'}`);
      }
    };

    this.ws.onclose = (e) => {
      console.log(`DoubaoASR: WebSocket closed. Code: ${e.code}, Reason: ${e.reason}`);
      this.emit('debug', `WS Closed: ${e.code} ${e.reason}`);
      this.emit('disconnected');
    };
  }

  // 提取公共的二进制帧处理逻辑
   private processBinaryFrame(buf: Buffer) {
     let msgData: any;
     
     // Debug: 打印前 16 字节的 Hex，用于诊断协议头
     const headHex = buf.slice(0, 16).toString('hex');
     // this.emit('debug', `Bin RX (${buf.length}): ${headHex}...`);

     // 1. 解析 Header (0-3 byte)
     // Byte 0: Version(4) | HeaderSize(4)
     const version = buf[0] >> 4;
     const headerSizeVal = buf[0] & 0xF;
     const headerSize = headerSizeVal * 4; // header size in bytes
     
     // Byte 1: MsgType(4) | Flags(4)
     const msgType = (buf[1] >> 4) & 0xF;
     const flags = buf[1] & 0xF;
     
     // 检查是否包含 Sequence Number (根据文档: Flags bit 0 为 1 表示包含)
     // 0b0001 (Has Seq) or 0b0011 (Has Seq Neg)
     let seqSize = 0;
     if ((flags & 0x1) === 1) {
         seqSize = 4;
     }

     // 2. 解析 Payload Size
     // Payload Size 位于 Header + SequenceNumber 之后
     const sizeOffset = headerSize + seqSize;
     
     if (buf.length < sizeOffset + 4) {
         this.emit('debug', `Incomplete frame: Need size at ${sizeOffset}, len ${buf.length}`);
         return;
     }
     
     const payloadSize = buf.readUInt32BE(sizeOffset);
     const payloadOffset = sizeOffset + 4;

     // 检查完整性
     if (buf.length < payloadOffset + payloadSize) {
         // this.emit('debug', `Incomplete body: Need ${payloadOffset + payloadSize}, Got ${buf.length}`);
         return;
     }

     const payloadBuf = buf.slice(payloadOffset, payloadOffset + payloadSize);
     
     // Byte 2: Serial(4) | Compression(4)
     const serial = (buf[2] >> 4) & 0xF;
     const compression = buf[2] & 0xF;
     
     if (compression === 0) { // No Compression
         if (serial === 1) { // JSON
             const jsonStr = payloadBuf.toString('utf8');
             try {
                 msgData = JSON.parse(jsonStr);
             } catch (e) {
                 this.emit('debug', `JSON Error: ${e}`);
                 return;
             }
         } else {
             // this.emit('debug', `Non-JSON Serial: ${serial}`);
             return;
         }
     } else if (compression === 1) { // Gzip
          this.emit('debug', `Received Gzip (not supported yet)`);
          return;
     }

     // 3. 处理消息内容
     if (msgData) {
        // MsgType 0b1001 (9) = Full Server Response (正常识别结果)
        if (msgType === 0x9) {
            if (msgData.result && msgData.result.text) {
                this.emit('text', msgData.result.text);
            }
            // V3 协议正常响应可能没有 code/message，直接返回 result
            return;
        }
        
        // MsgType 0b1111 (15) = Server Error
        if (msgType === 0xF) {
            const code = msgData.code;
            const message = msgData.message || 'Unknown Error';
            this.emit('debug', `Server Error: ${message} (${code})`);
            
            if (code === 403 || String(message).includes('403')) {
                this.emit('debug', `❌ 403 Forbidden: 请检查火山引擎控制台 -> 服务管理 -> 确认 Resource ID 对应的服务已开通`);
                this.emit('error', `403: 服务未开通或权限不足`);
            } else if (code === 401) {
                this.emit('debug', `❌ 401 Unauthorized: 鉴权失败`);
            }
            return;
        }

        // Fallback: 尝试读取通用错误字段 (兼容 V1/V2)
        if (msgData.code && msgData.code !== 1000) {
             const message = msgData.message || '';
             this.emit('debug', `Server Msg: ${message} (${msgData.code})`);
        }
     }
   }
    
  private sendAudioChunk(base64Data: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    
    if (!base64Data || base64Data.length === 0) return;

    // 将 base64 转为 Buffer
    const audioBuffer = Buffer.from(base64Data, 'base64');
    if (audioBuffer.length === 0) return;
    
    // 发送 Audio Only Request (Binary Frame)
    // Message Type: 0b0010 (Audio Only)
    // Serialization: 0b0000 (None)
    this.sendBinaryFrame(
      0b0010, 
      0b0000, 
      0b0000, 
      audioBuffer
    );
  }

  // 构造并发送二进制帧 (V3 协议可能略有不同，但 Volcengine 通常共享 Framing)
  // 保持 V2 Framing: Header(4) + PayloadSize(4) + Payload
  // Header: [Ver/HeaderSize, MsgType/Flags, Serial/Compression, Reserved]
  private sendBinaryFrame(msgType: number, msgFlags: number, serialMethod: number, payload: string | Buffer) {
    if (!this.ws) return;

    let payloadBuffer: Buffer;
    if (typeof payload === 'string') {
      payloadBuffer = Buffer.from(payload, 'utf-8');
    } else {
      payloadBuffer = payload;
    }

    // 1. Header (4 bytes)
    const header = Buffer.alloc(4);
    
    // Byte 0: Version (4 bits) | Header Size (4 bits)
    // Version = 1 (0001), Header Size = 1 (0001 -> 4 bytes)
    header.writeUInt8(0x11, 0); 
    
    // Byte 1: Message Type (4 bits) | Specific Flags (4 bits)
    // MsgType: 1=Full Client, 2=Audio Only
    const byte1 = ((msgType & 0xF) << 4) | (msgFlags & 0xF);
    header.writeUInt8(byte1, 1);
    
    // Byte 2: Serialization (4 bits) | Compression (4 bits)
    // Serial: 0=None, 1=JSON
    // Compression: 0=None, 1=Gzip
    const byte2 = ((serialMethod & 0xF) << 4) | (0x00 & 0xF); // No compression
    header.writeUInt8(byte2, 2);
    
    // Byte 3: Reserved (0x00)
    header.writeUInt8(0x00, 3);

    // 2. Payload Size (4 bytes, Big Endian)
    const sizeBuffer = Buffer.alloc(4);
    sizeBuffer.writeUInt32BE(payloadBuffer.length, 0);

    // 3. Combine: Header + Size + Payload
    const frame = Buffer.concat([header, sizeBuffer, payloadBuffer]);

    // Send
    this.ws.send(frame);
  }

  private closeWebSocket() {
    if (this.ws) {
      // 移除所有监听器，防止关闭过程中触发报错
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;

      try {
        this.ws.close();
      } catch (e) {
        // ignore close errors
      }
      this.ws = null;
    }
  }
}

export const doubaoAsrService = new DoubaoAsrService();
