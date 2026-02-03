import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  StatusBar,
  useColorScheme,
  TouchableOpacity,
  useWindowDimensions,
  Animated,
  Easing,
  LogBox,
  PermissionsAndroid,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Orientation from 'react-native-orientation-locker';
import { useDoubaoAsr } from './src/hooks/useDoubaoAsr';

// 忽略特定的警告
LogBox.ignoreLogs([
  'new NativeEventEmitter()', 
  'Cannot read property \'FRAME_EMITTER_KEY\' of null'
]);

function App(): React.JSX.Element {
  const isDarkMode = useColorScheme() === 'dark';
  const [currentPage, setCurrentPage] = useState<'home' | 'eyes'>('home');

  const requestAudioPermission = async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          {
            title: '麦克风权限申请',
            message: 'Working Mate 需要访问您的麦克风以进行语音对话。',
            buttonNeutral: '稍后询问',
            buttonNegative: '取消',
            buttonPositive: '确定',
          },
        );
        if (granted === PermissionsAndroid.RESULTS.GRANTED) {
          console.log('You can use the microphone');
          setCurrentPage('eyes');
        } else {
          console.log('Camera permission denied');
          Alert.alert('权限被拒绝', '无法使用语音功能，因为麦克风权限被拒绝。');
        }
      } catch (err) {
        console.warn(err);
      }
    } else {
      setCurrentPage('eyes');
    }
  };

  useEffect(() => {
    // 仅在 Home 页面时锁定竖屏
    if (currentPage === 'home') {
      Orientation.lockToPortrait();
    }
  }, [currentPage]);

  const backgroundStyle = {
    backgroundColor: isDarkMode ? '#1a1a1a' : '#F0F2F5',
    flex: 1,
  };

  const textStyle = {
    color: isDarkMode ? '#FFF' : '#333',
  };

  return (
    <SafeAreaProvider>
      <StatusBar
        barStyle={isDarkMode ? 'light-content' : 'dark-content'}
        backgroundColor={currentPage === 'eyes' ? '#000' : backgroundStyle.backgroundColor}
        hidden={currentPage === 'eyes'}
      />
      
      {currentPage === 'eyes' ? (
        <CyberEyesPage onBack={() => setCurrentPage('home')} />
      ) : (
        <SafeAreaView style={backgroundStyle}>
          <View style={styles.container}>
            <View style={styles.header}>
              <Text style={[styles.title, textStyle]}>Working Mate</Text>
              <Text style={[styles.subtitle, textStyle]}>
                您的工作好帮手
              </Text>
            </View>
            
            <View style={styles.footer}>
              <TouchableOpacity 
                style={styles.startButton} 
                onPress={requestAudioPermission}
                activeOpacity={0.8}
              >
                <Text style={styles.startButtonText}>Start</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}

// 赛博眼睛页面组件
const CyberEyesPage = ({ onBack }: { onBack: () => void }) => {
  const { width, height } = useWindowDimensions();
  // 简单的手机/平板判断 (横屏下高度 < 500 视为手机)
  const isSmallScreen = height < 500;

  // 眨眼动画 (Scale Y)
  const scaleY = useRef(new Animated.Value(1)).current;
  // 眼睛高度动画 (用于睡眠模式的圆角矩形变形)
  const eyeHeight = useRef(new Animated.Value(120)).current;
  // 瞳孔移动动画
  const pupilX = useRef(new Animated.Value(0)).current;
  // 呼噜泡大小动画
  const bubbleScale = useRef(new Animated.Value(0)).current;
  // 音量平滑动画
  const animatedVolume = useRef(new Animated.Value(0)).current;
  // 思考动画
  const thinkingScale = useRef(new Animated.Value(1)).current;
  
  // 关键词唤醒检测 (ASR)
  const {
    isDetected,
    isSleeping,
    isListening,
    isThinking, // 思考状态
    emotion, // 情感状态
    error,
    transcript,
    volume,
    debugInfo,
    llmResponse, // 获取 LLM 回复
    // ttsDebugInfo // TTS 调试信息
  } = useDoubaoAsr();

  // 移除本地 expression 状态，直接使用 hook 中的 emotion
  // const [expression, setExpression] = useState<'normal' | 'sad'>('normal');
  
  // 调试信息列表 (已移除)
  // const [debugHistory, setDebugHistory] = useState<string[]>([]);
  
  // 更新历史记录 (已移除)
  /*
  useEffect(() => {
      if (ttsDebugInfo) {
          setDebugHistory(prev => {
              const newHistory = [ttsDebugInfo, ...prev].slice(0, 5); // 只保留最近5条
              return newHistory;
          });
      }
  }, [ttsDebugInfo]);
  */

  useEffect(() => {
    // 进入页面时锁定横屏
    Orientation.lockToLandscape();

    let blinkLoop: Animated.CompositeAnimation | null = null;
    let pupilSequence: Animated.CompositeAnimation | null = null;
    let bubbleLoop: Animated.CompositeAnimation | null = null;

    if (isSleeping) {
        // 睡眠模式：
        // 1. 恢复 ScaleY 为 1 (不压扁)
        // 2. 减小高度变为圆角矩形 (Pill Shape)
        Animated.parallel([
            Animated.timing(scaleY, {
                toValue: 1,
                duration: 500,
                useNativeDriver: false, // height不支持native
            }),
            Animated.timing(eyeHeight, {
                toValue: 25, // 睡眠时高度，形成圆角矩形
                duration: 500,
                useNativeDriver: false,
                easing: Easing.out(Easing.ease)
            }),
            // 瞳孔归位
            Animated.timing(pupilX, {
                toValue: 0,
                duration: 500,
                useNativeDriver: false // 保持一致
            })
        ]).start();

        // 启动呼噜泡动画
        bubbleScale.setValue(0);
        bubbleLoop = Animated.loop(
            Animated.sequence([
                Animated.timing(bubbleScale, {
                    toValue: 1.2,
                    duration: 2000,
                    useNativeDriver: true,
                    easing: Easing.inOut(Easing.ease),
                }),
                Animated.timing(bubbleScale, {
                    toValue: 0.5,
                    duration: 2000,
                    useNativeDriver: true,
                    easing: Easing.inOut(Easing.ease),
                })
            ])
        );
        bubbleLoop.start();

    } else {
        // 唤醒模式：睁眼，启动动画
        
        // 1. 恢复高度 (根据表情)
        // 惊讶时眼睛变大 (150)，眯眼时变小 (60)，正常 (120)
        let targetHeight = 120;
        if (emotion === 'surprised') targetHeight = 150;
        if (emotion === 'happy') targetHeight = 80; // 开心时稍微眯眼
        if (emotion === 'sad' || emotion === 'angry') targetHeight = 80; // 难过/生气时压扁一点
        
        Animated.timing(eyeHeight, {
            toValue: targetHeight,
            duration: 300,
            useNativeDriver: false
        }).start();

        // 2. 确保 ScaleY 为 1 (可能从上一次眨眼残留)
        scaleY.setValue(1);

        // 眨眼循环
        const blinkSequence = Animated.sequence([
          Animated.delay(3000), // 睁眼 3秒
          Animated.timing(scaleY, {
            toValue: 0.1, // 闭眼 (仍然使用 ScaleY 做眨眼，因为它更干脆)
            duration: 150,
            useNativeDriver: false,
          }),
          Animated.timing(scaleY, {
            toValue: 1, // 睁眼
            duration: 150,
            useNativeDriver: false,
          }),
          Animated.delay(100), // 快速双眨眼效果
          Animated.timing(scaleY, {
            toValue: 0.1,
            duration: 150,
            useNativeDriver: false,
          }),
          Animated.timing(scaleY, {
            toValue: 1,
            duration: 150,
            useNativeDriver: false,
          }),
        ]);

        // 瞳孔微动循环
        const pupilAnim = Animated.sequence([
            Animated.delay(2000),
            Animated.timing(pupilX, {
              toValue: 15, // 向右看
              duration: 300,
              useNativeDriver: false,
              easing: Easing.elastic(1),
            }),
            Animated.delay(1000),
            Animated.timing(pupilX, {
              toValue: -15, // 向左看
              duration: 300,
              useNativeDriver: false,
              easing: Easing.elastic(1),
            }),
            Animated.delay(1000),
            Animated.timing(pupilX, {
              toValue: 0, // 回正
              duration: 300,
              useNativeDriver: false,
              easing: Easing.elastic(1),
            }),
        ]);
        
        blinkLoop = Animated.loop(blinkSequence);
        pupilSequence = Animated.loop(pupilAnim);

        blinkLoop.start();
        pupilSequence.start();
    }

    return () => {
      if (blinkLoop) blinkLoop.stop();
      if (pupilSequence) pupilSequence.stop();
      if (bubbleLoop) bubbleLoop.stop();
    };
  }, [isSleeping, emotion]); // 添加 emotion 依赖

  // 音量平滑动画驱动
  useEffect(() => {
    // 放大音量信号，让正常说话 (0.1~0.3) 也能产生明显波动
    // 阈值从 0.05 降低到 0.01，极大提高灵敏度
    const amplifiedVolume = Math.min(volume * 5, 1); 

    Animated.timing(animatedVolume, {
      toValue: volume > 0.01 ? amplifiedVolume : 0, // 阈值处理
      duration: 100, // 100ms 平滑过渡
      useNativeDriver: false, // height 不支持 native driver
      easing: Easing.out(Easing.quad), 
    }).start();
  }, [volume]);

  // 思考动画驱动
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    if (isThinking) {
        loop = Animated.loop(
            Animated.sequence([
                Animated.timing(thinkingScale, {
                    toValue: 1.2,
                    duration: 800,
                    useNativeDriver: true,
                    easing: Easing.inOut(Easing.ease),
                }),
                Animated.timing(thinkingScale, {
                    toValue: 1,
                    duration: 800,
                    useNativeDriver: true,
                    easing: Easing.inOut(Easing.ease),
                })
            ])
        );
        loop.start();
    } else {
        thinkingScale.setValue(1);
    }
    return () => loop?.stop();
  }, [isThinking]);

  // 单独的 Effect 用于组件卸载时的清理
  useEffect(() => {
      return () => {
          Orientation.lockToPortrait();
      }
  }, []);

  // 获取眼睛旋转角度
  const getEyeRotation = (isLeft: boolean) => {
      if (emotion === 'angry') return isLeft ? '20deg' : '-20deg'; // 生气：倒八字
      if (emotion === 'sad') return isLeft ? '-15deg' : '15deg'; // 难过：八字
      return '0deg';
  };

  // 获取瞳孔样式
  const getPupilStyle = () => {
      if (emotion === 'sad' || emotion === 'angry') return styles.pupilFlatTop;
      if (emotion === 'happy') return styles.pupilFlatBottom;
      return null;
  };

  return (
    <View style={styles.eyesPageContainer}>
      <TouchableOpacity 
        activeOpacity={1} 
        onPress={onBack} 
        style={[
            styles.landscapeContainer,
            isSmallScreen && { paddingBottom: 30 } // 手机上稍微上移眼睛
        ]}
      >
        {/* 左上角 声波可视化 (Waveform) - 睡眠时隐藏 */}
        {!isSleeping && (
          <View style={styles.waveformContainer}>
             {[0.4, 0.7, 1.0, 0.7, 0.4].map((scale, index) => (
                 <Animated.View 
                     key={index} 
                     style={[
                         styles.waveBar, 
                         { 
                             // 使用动画值插值计算高度
                             height: animatedVolume.interpolate({
                                 inputRange: [0, 1],
                                 outputRange: [20, 20 + 500 * scale] // 0 -> 20, 1 -> 20 + 500 * scale
                             }),
                             // 动态透明度也使用插值
                             opacity: animatedVolume.interpolate({
                                 inputRange: [0, 0.05, 1],
                                 outputRange: [0.6, 1, 1]
                             })
                         }
                     ]} 
                 />
             ))}
          </View>
        )}
        
        {/* 右上角 思考状态 */}
        {isThinking && (
            <Animated.View style={[styles.thinkingContainer, { transform: [{ scale: thinkingScale }] }]}>
                <Text style={styles.thinkingEmoji}>💭</Text>
            </Animated.View>
        )}

        {/* 呼噜泡 (Sleep Bubble) */}
        {isSleeping && (
            <View style={styles.bubbleContainer}>
                <Animated.View style={[styles.bubble, { transform: [{ scale: bubbleScale }] }]}>
                    <View style={styles.bubbleHighlight} />
                </Animated.View>
            </View>
        )}

        {/* LLM 回复显示 */}
        {!isSleeping && llmResponse ? (
            <View style={[
                styles.llmResponseContainer,
                isSmallScreen && {
                    bottom: 10,
                    width: '95%',
                    paddingVertical: 8,
                    paddingHorizontal: 15,
                    backgroundColor: 'rgba(0, 0, 0, 0.4)', // 增加透明度
                }
            ]}>
                <Text style={[
                    styles.llmResponseText,
                    isSmallScreen && {
                        fontSize: 16,
                        lineHeight: 22
                    }
                ]}>{llmResponse}</Text>
            </View>
        ) : null}

        {/* 左侧感叹号 */}
        {isDetected && (
          <Text style={styles.alertEmoji}>❕</Text>
        )}
        
        {/* 错误提示 */}
        {error && (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>ASR 错误: {error}</Text>
          </View>
        )}

        {/* TTS Debug Info History (已移除) */}
        {/* {debugHistory.length > 0 ? (
            <View style={styles.debugContainer}>
                {debugHistory.map((info, index) => (
                    <Text key={index} style={[styles.debugText, { opacity: 1 - index * 0.15 }]}>
                        {info}
                    </Text>
                ))}
            </View>
        ) : null} */}

        {/* 左眼 */}
        <Animated.View style={[
            styles.eyeContainer, 
            { 
                transform: [
                    { scaleY },
                    { rotate: getEyeRotation(true) } // 添加旋转
                ] 
            }
        ]}>
          <View style={styles.eyeFrame}>
            <Animated.View style={[
              styles.pupil, 
              getPupilStyle(), // 动态样式
              { height: eyeHeight }, // 动态高度
              { transform: [{ translateX: pupilX }] }
            ]} />
          </View>
        </Animated.View>
        
        {/* 右眼 */}
        <Animated.View style={[
            styles.eyeContainer, 
            { 
                transform: [
                    { scaleY },
                    { rotate: getEyeRotation(false) } // 添加旋转
                ] 
            }
        ]}>
          <View style={styles.eyeFrame}>
            <Animated.View style={[
              styles.pupil, 
              getPupilStyle(), // 动态样式
              { height: eyeHeight }, // 动态高度
              { transform: [{ translateX: pupilX }] }
            ]} />
          </View>
        </Animated.View>

        {/* 右侧感叹号 */}
        {isDetected && (
          <Text style={styles.alertEmoji}>❕</Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  // ... existing styles ...
  waveformContainer: {
    position: 'absolute',
    top: 30,
    left: 30,
    width: 60,
    height: 60,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center', // 垂直居中，让声波向上下延伸
    gap: 4, // 条形间距
    zIndex: 50,
  },
  waveBar: {
    width: 6,
    backgroundColor: '#66FFFF', // 赛博浅蓝
    borderRadius: 3, // 圆角
  },
  
  thinkingContainer: {
    position: 'absolute',
    top: 30,
    right: 30,
    zIndex: 50,
  },
  thinkingEmoji: {
    fontSize: 50,
    color: '#FFF',
    textShadowColor: '#66FFFF',
    textShadowRadius: 10,
  },

  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingVertical: 100,
    alignItems: 'center',
  },
  header: {
    alignItems: 'center',
  },
  title: {
    fontSize: 36,
    fontWeight: '800', // 更粗的字体
    marginBottom: 12,
    letterSpacing: 1,
  },
  subtitle: {
    fontSize: 18,
    opacity: 0.7,
    letterSpacing: 0.5,
  },
  footer: {
    width: '100%',
    alignItems: 'center',
    paddingBottom: 50,
  },
  startButton: {
    backgroundColor: '#007AFF', // 经典的蓝色按钮
    paddingVertical: 18,
    paddingHorizontal: 60,
    borderRadius: 30, // 圆角
    elevation: 5, // 安卓阴影
    shadowColor: '#000', // iOS 阴影
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  startButtonText: {
    color: '#FFF',
    fontSize: 22,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  
  // Eyes Page Styles
  eyesPageContainer: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  landscapeContainer: {
    flex: 1,
    flexDirection: 'row', // 横向排列
    justifyContent: 'center',
    alignItems: 'center',
    gap: 40, // 眼睛间距
    width: '100%',
    height: '100%',
  },
  alertEmoji: {
    fontSize: 100,
    color: '#FFF',
    textShadowColor: '#FFF',
    textShadowRadius: 20,
  },
  errorContainer: {
    position: 'absolute',
    top: 20,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 999,
  },
  errorText: {
    color: 'red',
    fontSize: 16,
    fontWeight: 'bold',
    backgroundColor: 'rgba(0,0,0,0.7)',
    padding: 5,
  },
  
  debugContainer: {
    position: 'absolute',
    top: 60, // Below error container
    left: 20, // Add padding
    right: 20, // Add padding
    alignItems: 'flex-start', // Align left for readability
    zIndex: 999,
    maxHeight: 200, // Limit height
  },
  debugText: {
    color: '#00FF00', // Green for debug
    fontSize: 10, // Smaller font
    fontWeight: 'bold',
    backgroundColor: 'rgba(0,0,0,0.8)', // Darker background
    padding: 2,
    marginBottom: 2, // Space between lines
    width: '100%', // Full width
  },

  eyeContainer: {
    width: 180,
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
  },
  eyeFrame: {
    width: 120,
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
    // 移除边框和背景，只保留布局
  },
  pupil: {
    width: 120,
    height: 120,
    backgroundColor: '#FFF', // 白色眼睛
    borderRadius: 60, // 圆形
    shadowColor: '#FFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 20,
    elevation: 20, // 发光效果
  },
  pupilFlatTop: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    borderBottomLeftRadius: 60,
    borderBottomRightRadius: 60,
    // marginTop: 20, // 稍微下移
  },
  pupilFlatBottom: {
    borderTopLeftRadius: 60,
    borderTopRightRadius: 60,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    // marginBottom: 20, // 稍微上移
  },
  bubbleContainer: {
    position: 'absolute',
    top: '55%', // 位于两眼之间偏下位置
    zIndex: 100,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bubble: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(200, 240, 255, 0.4)', // 半透明淡蓝白色
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bubbleHighlight: {
    position: 'absolute',
    top: 10,
    right: 12,
    width: 15,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    transform: [{ rotate: '45deg' }],
  },
  llmResponseContainer: {
    position: 'absolute',
    bottom: 80, // 位于屏幕下方
    width: '90%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)', // 半透明背景增加可读性
    paddingVertical: 15,
    paddingHorizontal: 20,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 255, 0.3)', // 赛博青色边框
    zIndex: 200,
  },
  llmResponseText: {
    color: '#00FFFF', // 赛博青
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    textShadowColor: '#00FFFF',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 10,
    fontFamily: 'monospace', // 科技感字体
  }
});

export default App;
