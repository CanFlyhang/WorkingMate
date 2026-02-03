import { useState, useEffect, useRef } from 'react';
import { doubaoAsrService } from '../services/DoubaoAsrService';
import { deepseekService } from '../services/DeepSeekService';
import { doubaoTtsService } from '../services/DoubaoTtsService';

export const useDoubaoAsr = () => {
  const [isDetected, setIsDetected] = useState(false);
  const [isSleeping, setIsSleeping] = useState(false); // 睡眠状态
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false); // 思考状态
  const [emotion, setEmotion] = useState<'normal' | 'sad' | 'happy' | 'angry' | 'surprised'>('normal'); // 情感状态
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState('');
  const [llmResponse, setLlmResponse] = useState(''); // LLM 回复
  const [volume, setVolume] = useState(0);
  const [debugInfo, setDebugInfo] = useState('');
  const [ttsDebugInfo, setTtsDebugInfo] = useState('');
  
  // 使用 Ref 来记录上一次文本中关键词出现的次数，通过计数变化来触发
  const lastKeywordCount = useRef(0);
  // 定时器 Ref，用于重置 UI
  const detectionTimer = useRef<NodeJS.Timeout | null>(null);
  // 最后活动时间 Ref，用于计算静默时长
  const lastActivityTime = useRef(Date.now());
  // 睡眠状态 Ref (用于在闭包中访问最新状态)
  const isSleepingRef = useRef(false);
  // 记录上一次处理的文本，防止重复发送
  const lastProcessedText = useRef('');
  // 缓存待显示的 LLM 完整回复
  const pendingResponseRef = useRef('');
  // TTS 流式缓冲
  const ttsBufferRef = useRef('');
  
  // 静音检测定时器 (用于触发 LLM)
  const silenceTimer = useRef<NodeJS.Timeout | null>(null);

  // 简单的关键词情感分析
  const analyzeEmotion = (text: string) => {
      const happyKeywords = ['开心', '快乐', '笑', '哈哈', 'happy', '棒', '赞', '喜欢', '爱你'];
      const sadKeywords = ['难过', '伤心', '哭', '悲伤', 'sad', '呜呜', '遗憾', '失望', '痛苦'];
      const angryKeywords = ['生气', '愤怒', '讨厌', '滚', 'angry', '烦', '死', '恨', '闭嘴'];
      const surprisedKeywords = ['惊讶', '哇', '真的吗', 'surprised', '天啊', '震惊', '厉害', '牛'];

      if (happyKeywords.some(k => text.includes(k))) return 'happy';
      if (sadKeywords.some(k => text.includes(k))) return 'sad';
      if (angryKeywords.some(k => text.includes(k))) return 'angry';
      if (surprisedKeywords.some(k => text.includes(k))) return 'surprised';
      return 'normal';
  };

  // 检查是否应该进入睡眠状态
  useEffect(() => {
    const interval = setInterval(() => {
      if (!isSleepingRef.current && Date.now() - lastActivityTime.current > 10000) {
        console.log('No activity for 10s, entering Sleep Mode 💤');
        setIsSleeping(true);
        isSleepingRef.current = true;
        // 进入睡眠时清理状态
        setLlmResponse('');
        lastProcessedText.current = '';
      }
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // 监听 transcript 变化，实现静音检测和 LLM 调用
  useEffect(() => {
    // 如果在睡眠中或文本为空，不处理
    if (isSleeping || !transcript.trim()) return;

    // 清除之前的定时器
    if (silenceTimer.current) clearTimeout(silenceTimer.current);

    // 设置新的定时器：1.5秒没有新文本更新，则认为一句话结束
    silenceTimer.current = setTimeout(() => {
        // 去除唤醒词，获取实际内容
        const cleanText = transcript.replace(/鸡腿航|机腿航|鸡腿行/g, '').trim();
        
        // 1. 确保有实际内容
        // 2. 确保内容与上次处理的不同 (防止重复)
        // 3. 确保当前非睡眠状态 (双重检查)
        if (cleanText.length > 0 && cleanText !== lastProcessedText.current && !isSleepingRef.current) {
             console.log('Sentence end detected, sending to LLM:', cleanText);
             lastProcessedText.current = cleanText;
             
             // 分析情感并更新状态
             const detectedEmotion = analyzeEmotion(cleanText);
             console.log('Detected Emotion:', detectedEmotion);
             setEmotion(detectedEmotion);

             // 5秒后恢复正常表情
             if (detectedEmotion !== 'normal') {
                 setTimeout(() => setEmotion('normal'), 5000);
             }
             
             // 开始思考
             setIsThinking(true);
             
             // 调用 LLM
             // setLlmResponse('Thinking...'); // 移除 Thinking 状态，以实现"音频出来时文字才显示"
             
             // 重置 LLM 响应状态以便流式更新
             let fullResponse = '';
             ttsBufferRef.current = '';
             
             // 停止之前的 TTS（如果有）
             doubaoTtsService.stop();
             
             deepseekService.streamChat(cleanText, (token) => {
                  // 移除流式过程中的状态变更，等待 TTS 播放时再关闭思考状态
                  fullResponse += token;
                  pendingResponseRef.current = fullResponse;
                  
                  // 移除流式分句 TTS 逻辑，改为接收完整回复后再合成
                  // 这样可以避免句子中间的停顿，虽然延迟会增加，但配合思考动画体验更好
             }, () => {
                 console.log('LLM Stream complete');
                 // 流式输出结束后，一次性合成完整语音
                 // 清洗文本：去除所有换行符，将多余空格替换为单个空格，防止 TTS 分段合成
                 if (pendingResponseRef.current.trim()) {
                     const cleanResponse = pendingResponseRef.current
                        .replace(/\n/g, '') // 移除换行符
                        .replace(/\s+/g, ' '); // 合并空格

                     console.log('Synthesizing full response (cleaned):', cleanResponse);
                     doubaoTtsService.speak(cleanResponse);
                 }
             });
        }
    }, 1500);

    return () => {
        if (silenceTimer.current) clearTimeout(silenceTimer.current);
    };
  }, [transcript, isSleeping]);

  useEffect(() => {
    let isMounted = true;

    const onText = (text: string) => {
      if (!isMounted) return;
      console.log('ASR Transcript:', text);
      setTranscript(text);

      // 1. 优先检测唤醒词 (Wake Word)
      const matches = text.match(/鸡腿航|机腿航|鸡腿行/g);
      const currentCount = matches ? matches.length : 0;
      let justWokeUp = false;

      // 只有当关键词数量增加时（说明出现了新的关键词），才触发唤醒
      if (currentCount > lastKeywordCount.current) {
        console.log(`Keyword detected! Count: ${currentCount} (was ${lastKeywordCount.current})`);
        
        // 唤醒逻辑：无论是否睡眠，都唤醒并重置时间
        if (isSleepingRef.current) {
           console.log('Waking up from Sleep Mode!');
           setIsSleeping(false);
           isSleepingRef.current = false;
        }
        lastActivityTime.current = Date.now();
        justWokeUp = true; // 标记刚刚唤醒，防止同帧触发睡眠

        setIsDetected(true);
        
        // 如果有之前的定时器，先清除
        if (detectionTimer.current) {
          clearTimeout(detectionTimer.current);
        }

        // 1.5秒后重置检测状态 (UI 消失)
        detectionTimer.current = setTimeout(() => {
          if (isMounted) setIsDetected(false);
          detectionTimer.current = null;
        }, 1500);
      } else {
        // 如果没有关键词，但有语音输入，且处于非睡眠状态，则刷新活跃时间
        // 如果处于睡眠状态，普通语音不刷新时间（保持睡眠）
        if (!isSleepingRef.current && text.trim().length > 0) {
           lastActivityTime.current = Date.now();
        }
      }
      
      // 更新计数器状态
      lastKeywordCount.current = currentCount;

      // 2. 检测睡眠词 "拜拜" (包含模糊匹配)
      // 只有在非睡眠状态，且没有刚刚唤醒的情况下才检测
      // 关键修复：检查睡眠词是否出现在唤醒词之后 (防止历史文本中的睡眠词再次触发)
      if (!isSleepingRef.current && !justWokeUp) {
          const wakeKeywords = ['鸡腿航', '机腿航', '鸡腿行'];
          const sleepKeywords = ['拜拜', '白白'];

          let lastWakeIndex = -1;
          for (const word of wakeKeywords) {
              lastWakeIndex = Math.max(lastWakeIndex, text.lastIndexOf(word));
          }

          let lastSleepIndex = -1;
          for (const word of sleepKeywords) {
              lastSleepIndex = Math.max(lastSleepIndex, text.lastIndexOf(word));
          }

          // 只有当检测到睡眠词，且睡眠词出现在最后一次唤醒词之后时，才进入睡眠
          if (lastSleepIndex > -1 && lastSleepIndex > lastWakeIndex) {
              console.log('Sleep word "拜拜" detected (and is latest)! Entering Sleep Mode.');
              setIsSleeping(true);
              isSleepingRef.current = true;
              // 清理状态
              setLlmResponse('');
              lastProcessedText.current = '';
          }
      }
    };

    const onError = (err: string) => {
      if (!isMounted) return;
      setError(err);
    };

    const onConnected = () => {
      if (!isMounted) return;
      setIsListening(true);
      setError(null);
    };

    const onDisconnected = () => {
      if (!isMounted) return;
      setIsListening(false);
    };

    const onVolume = (vol: number) => {
      if (!isMounted) return;
      setVolume(vol);
      // 如果音量超过阈值（有人说话），且处于非睡眠状态，则刷新活跃时间
      // 提高阈值到 0.15 以避免环境噪音阻止睡眠
      if (!isSleepingRef.current && vol > 0.15) {
        lastActivityTime.current = Date.now();
      }
    };

    const onAsrDebug = (info: string) => {
        if (isMounted) setDebugInfo(info);
    };

    // TTS Listeners
    const onTtsError = (err: string) => {
        console.error('[TTS Error]', err);
        if (isMounted) setError(`TTS Error: ${err}`);
    };

    const onTtsDebug = (info: string) => {
        console.log('[TTS Debug]', info);
        if (isMounted) setTtsDebugInfo(info);
        // 如果包含 Payload 信息，在控制台也打印出来，方便 adb logcat 查看
        if (info.includes('Payload')) {
            console.log('!!! TTS PAYLOAD CAPTURED !!!', info);
        }
    };

    const onTtsStart = () => {
        console.log('TTS Playback Started - Stopping ASR to prevent feedback');
        // TTS 开始播放时，关闭思考状态
        setIsThinking(false);
        // 显示完整文字
        setLlmResponse(pendingResponseRef.current);
        // 暂停 ASR 录音
        doubaoAsrService.stop();
    };

    const onTtsStop = () => {
        console.log('TTS Playback Stopped - Restarting ASR');
        // 隐藏文字
        setLlmResponse('');
        // 恢复 ASR 录音
        doubaoAsrService.start();
    };
    
    // 绑定事件
    doubaoAsrService.on('text', onText);
    doubaoAsrService.on('error', onError);
    doubaoAsrService.on('connected', onConnected);
    doubaoAsrService.on('disconnected', onDisconnected);
    doubaoAsrService.on('volume', onVolume);
    doubaoAsrService.on('debug', onAsrDebug);

    // 绑定 TTS 事件 (防止未捕获的错误导致 crash)
    doubaoTtsService.on('error', onTtsError);
    doubaoTtsService.on('debug', onTtsDebug);
    doubaoTtsService.on('playback_start', onTtsStart);
    doubaoTtsService.on('playback_stop', onTtsStop);

    // 启动服务
    doubaoAsrService.start();

    return () => {
      isMounted = false;
      // 解绑事件
      doubaoAsrService.off('text', onText);
      doubaoAsrService.off('error', onError);
      doubaoAsrService.off('connected', onConnected);
      doubaoAsrService.off('disconnected', onDisconnected);
      doubaoAsrService.off('volume', onVolume);
      doubaoAsrService.off('debug', onAsrDebug);
      
      // 解绑 TTS 事件
      doubaoTtsService.off('error', onTtsError);
      doubaoTtsService.off('debug', onTtsDebug);
      doubaoTtsService.off('playback_start', onTtsStart);
      doubaoTtsService.off('playback_stop', onTtsStop);

      doubaoAsrService.stop();
    };
  }, []); // Remove dependency on isSleeping to avoid re-binding events. Handle isSleeping in ref or functional update if needed?
  // Actually, onText closes over isSleeping. If isSleeping changes, onText is stale?
  // Yes, useEffect dependency [] means onText sees initial isSleeping (false).
  // I need to use a Ref for isSleeping inside the callbacks, or add isSleeping to dependencies.
  // Adding isSleeping to dependencies will restart the service every time it sleeps/wakes, which is bad.
  // Solution: Use a Ref for isSleeping to be accessed inside onText/onVolume.

  return {
    isDetected,
    isSleeping,
    isListening,
    isThinking,
    emotion,
    error,
    transcript,
    llmResponse,
    volume,
    debugInfo,
    ttsDebugInfo
  };
};
