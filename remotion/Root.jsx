import React from 'react';
import {Zach3DVideo} from './story-animation/Zach3DVideo';
import {StickFigureVideo} from './story-animation/StickFigureVideo';
import {TemplateStudioVideo} from './template-studio/TemplateStudioVideo';
import {StoryAnimationVideo} from './story-animation/StoryAnimationVideo';
import {Zach3DPreview} from './story-animation/Zach3DPreview';
import {storyDurationInFrames} from '../lib/story-animation/schema.mjs';
import {Composition} from 'remotion';
import {LessonVideo} from './LessonVideo';
import {WhiteboardVideo} from './WhiteboardVideo';
import {CartoonVideo, totalDuration} from '../cartoon/engine/CartoonVideo';
import {MotionGraphicsVideo} from './motion/MotionGraphicsVideo';
import {ImageExplainerVideo} from './ImageExplainerVideo';
import {StudioComposition} from './StudioComposition';
import {CharacterEngineVideo, characterEngineDuration} from './character-engine/CharacterEngineVideo';
import {CharacterEngine3DVideo} from './character-engine/CharacterEngine3DVideo';
import {LessonVideoVideo, lessonVideoDurationFrames} from './lesson-video/LessonVideoVideo';
import {TextAnimationsVideo} from './text-animations/TextAnimationsVideo';

const FPS = 30;
const calculateMetadata = ({props}) => {
  const segments = props.segments || [];
  const totalSeconds = segments.reduce((sum, segment) => sum + (segment.durationSeconds || 3), 0) + 0.5;
  const vertical = props.orientation !== 'horizontal';
  return {
    durationInFrames: Math.max(FPS * 2, Math.round(totalSeconds * FPS)),
    fps: FPS,
    width: vertical ? 1080 : 1920,
    height: vertical ? 1920 : 1080,
  };
};

const cartoonDefaults = {
  orientation: '9:16',
  subtitles: true,
  brandLine: 'Shiney Brain Academy',
  narration: {},
  spec: {
    title: 'Cartoon lesson preview',
    description: '',
    caption: '',
    hashtags: [],
    music: 'none',
    characters: [{ref: 'a', name: 'Tobi', presetKey: 'tobi'}],
    scenes: [{
      id: 's1',
      heading: 'Welcome',
      narration: 'Welcome to this lesson.',
      visualConcept: 'classroom',
      layout: 'focus-center',
      cast: [{ref: 'a', action: 'wave', expression: 'happy', x: 500, y: 812, scale: 1, speaking: false}],
      props: [],
      camera: 'none',
      transition: 'fade',
    }],
  },
};

const calculateCartoonMetadata = ({props}) => {
  const seconds = totalDuration(props);
  const orientation = props.orientation || '9:16';
  const dimensions = orientation === '16:9'
    ? {width: 1920, height: 1080}
    : orientation === '1:1'
      ? {width: 1080, height: 1080}
      : {width: 1080, height: 1920};
  return {
    ...dimensions,
    fps: FPS,
    durationInFrames: Math.max(FPS * 2, Math.ceil(seconds * FPS)),
  };
};

// Dynamic Motion Graphics Engine: duration + dimensions follow the scene
// plan, so one composition serves every orientation and length.
const motionDefaults = {
  orientation: '9:16',
  subtitles: true,
  brandLine: 'Shiney Brain Academy',
  audio: {},
  spec: {
    direction: {
      palette: {bg: '#0B0F1A', bgAlt: '#141B2E', ink: '#EEF2FA', inkSoft: '#8B95AC', accent: '#6366F1', accent2: '#22D3EE', glow: '#6366F1', dark: true},
      typography: {display: 'Archivo Black', body: 'Poppins', displayCase: 'upper', tracking: 0.01, numericMono: false},
      shapes: ['rings'], particles: 'dust',
      light: {beams: 0.35, flashOnCut: 0.25, grain: 0.08, vignette: 0.4, scanlines: false},
      motion: {personality: 'smooth', energy: 0.6, staggerBase: 0.055, holdBias: 0.5, ease: 'expoOut'},
      intensity: 'balanced', cutSpeed: 1,
      transitions: ['push', 'wipe', 'scaleCut'], camera: ['pushIn', 'drift'],
      sfxKit: ['impact', 'whoosh'], musicKit: 'pulse',
    },
    scenes: [{
      id: 's1', index: 0, heading: 'PREVIEW',
      narration: 'Motion graphics preview',
      emphasis: [], numbers: [], layout: 'kineticHeadline',
      durationSeconds: 3, seed: 42, camera: 'pushIn',
      transition: {type: 'push', direction: 'left', duration: 0.5},
      sfx: [], shapes: ['lines'], accentWord: null, showSubtitle: true,
    }],
  },
};

const calculateMotionMetadata = ({props}) => {
  const scenes = props.spec?.scenes || [];
  const seconds = scenes.reduce((sum, scene) => sum + (scene.durationSeconds || 3), 0) + 0.5;
  const orientation = props.orientation || '9:16';
  const dimensions = orientation === '16:9'
    ? {width: 1920, height: 1080}
    : orientation === '1:1'
      ? {width: 1080, height: 1080}
      : {width: 1080, height: 1920};
  return {
    ...dimensions,
    fps: 30,
    durationInFrames: Math.max(60, Math.ceil(seconds * 30)),
  };
};


// Camera-Directed Character Animation Engine: one composition serves every
// orientation and length. Dimensions and duration follow the project JSON.
const characterDefaults = {
  project: null,
  orientation: '16:9',
  audioSrc: null,
};

const calculateCharacterMetadata = ({props}) => {
  const project = props.project || null;
  const orientation = (project && project.orientation) || props.orientation || '16:9';
  const dimensions = Number(project?.width) > 0 && Number(project?.height) > 0
    ? {width: Number(project.width), height: Number(project.height)}
    : orientation === '16:9'
      ? {width: 1920, height: 1080}
      : orientation === '1:1'
        ? {width: 1080, height: 1080}
        : {width: 1080, height: 1920};
  const fps = (project && project.fps) || FPS;
  const seconds = project ? characterEngineDuration(project) : 10;
  return {
    ...dimensions,
    fps,
    durationInFrames: Math.max(fps * 2, Math.ceil(seconds * fps) + Math.round(fps * 0.5)),
  };
};

const calculateCharacter3DMetadata = ({props}) => {
  const project = props.project || null;
  const orientation = (project && project.orientation) || props.orientation || '16:9';
  const dimensions = Number(project?.width) > 0 && Number(project?.height) > 0
    ? {width: Number(project.width), height: Number(project.height)}
    : orientation === '16:9'
      ? {width: 1920, height: 1080}
      : orientation === '1:1'
        ? {width: 1080, height: 1080}
        : {width: 1080, height: 1920};
  const fps = (project && project.fps) || FPS;
  const seconds = project ? characterEngineDuration(project) : 10;
  return {
    ...dimensions,
    fps,
    durationInFrames: Math.max(fps * 2, Math.ceil(seconds * fps)),
  };
};

const calculateTegakiMetadata=({props})=>{const scenes=props.scenes||[];const totalSeconds=scenes.reduce((sum,scene)=>sum+(Number(scene.durationSeconds)||5),0);const ratio=props.aspectRatio||'9:16';const dimensions=ratio==='16:9'?{width:1920,height:1080}:ratio==='1:1'?{width:1080,height:1080}:{width:1080,height:1920};return {durationInFrames:Math.max(FPS*2,Math.round(totalSeconds*FPS)),fps:FPS,...dimensions};};

// Text Animation Video Engine: kinetic typography with narration + captions.
// Duration and dimensions follow the scene plan; one composition serves every
// orientation and length.
const textAnimationDefaults = {
  preset: 'impact',
  animation: 'auto',
  brand: 'SHINEY BRAIN ACADEMY',
  orientation: '9:16',
  subtitles: true,
  audio: {},
  scenes: [
    { id: 't1', text: 'EVERY TOP STUDENT', emphasis: 'TOP', durationSeconds: 2.5 },
    { id: 't2', text: 'HAS A SYSTEM', emphasis: 'SYSTEM', durationSeconds: 2.5 },
    { id: 't3', text: 'BUILD YOURS TODAY', emphasis: 'YOURS', durationSeconds: 3 },
  ],
};
const calculateTextAnimationMetadata = ({props}) => {
  const scenes = props.scenes || [];
  const seconds = scenes.reduce((sum, scene) => sum + (Number(scene.durationSeconds) || 2.5), 0) + 0.5;
  const orientation = props.orientation || '9:16';
  const dimensions = orientation === '16:9' ? {width: 1920, height: 1080}
    : orientation === '1:1' ? {width: 1080, height: 1080}
    : {width: 1080, height: 1920};
  return { ...dimensions, fps: 30, durationInFrames: Math.max(60, Math.ceil(seconds * 30)) };
};

const calculateImageExplainerMetadata = ({props}) => ({ width: props.aspect === '16:9' ? 1920 : 1080, height: props.aspect === '9:16' ? 1920 : 1080, fps: FPS, durationInFrames: Math.max(1, Number(props.durationInFrames) ||
 60) });

const calculateStoryMetadata = ({props}) => {
  const project = props.project || {};
  const orientation = project.orientation || '9:16';
  const dimensions = orientation === '16:9' ? {width:1920,height:1080} : orientation === '1:1' ? {width:1080,height:1080} : {width:1080,height:1920};
  return {...dimensions, fps:30, durationInFrames:storyDurationInFrames(project)};
};

export const Root = () => (
  <>
    <Composition id="SBATemplateStudio" component={TemplateStudioVideo} durationInFrames={240} fps={FPS} width={1920} height={1080} defaultProps={{topic:"How the human heart works",template:"kurzgesagt",points:["The heart is a powerful muscle","It pumps blood around the body","Blood carries oxygen to every cell"]}} />
    <Composition id="SBAZach3DPreview" component={Zach3DPreview} durationInFrames={900} fps={FPS} width={720} height={1280} defaultProps={{}} />
    <Composition id="SBAStoryAnimation" component={StoryAnimationVideo} durationInFrames={600} fps={FPS} width={1080} height={1920} calculateMetadata={calculateStoryMetadata} defaultProps={{project:{title:"Story Motion Preview",orientation:"9:16",theme:{background:"#101827",accent:"#f6c945",text:"#f8fafc",secondary:"#60a5fa"},characters:[{id:"seed",name:"Seed",color:"#f6c945"}],scenes:[{id:"s1",duration:4,location:"the beginning",caption:"EVERYTHING STARTS SOMEWHERE",action:"idle",mood:"wonder",visual:"soil"},{id:"s2",duration:4,location:"a new chance",caption:"KEEP GROWING",action:"grow",mood:"brave",visual:"sprout"}]}}}/>
    <Composition id="SBAZach3D" component={Zach3DVideo} durationInFrames={600} fps={FPS} width={1080} height={1920} calculateMetadata={calculateStoryMetadata} defaultProps={{project:{title:"Story Motion Preview",orientation:"9:16",theme:{background:"#101827",accent:"#f6c945",text:"#f8fafc",secondary:"#60a5fa"},characters:[{id:"seed",name:"Seed",color:"#f6c945"}],scenes:[{id:"s1",duration:4,location:"the beginning",caption:"EVERYTHING STARTS SOMEWHERE",action:"idle",mood:"wonder",visual:"soil"},{id:"s2",duration:4,location:"a new chance",caption:"KEEP GROWING",action:"grow",mood:"brave",visual:"sprout"}]}}}/>
    <Composition id="SBAStickFigure" component={StickFigureVideo} durationInFrames={600} fps={FPS} width={1080} height={1920} calculateMetadata={calculateStoryMetadata} defaultProps={{project:{title:"Story Motion Preview",orientation:"9:16",theme:{background:"#101827",accent:"#f6c945",text:"#f8fafc",secondary:"#60a5fa"},characters:[{id:"seed",name:"Seed",color:"#f6c945"}],scenes:[{id:"s1",duration:4,location:"the beginning",caption:"EVERYTHING STARTS SOMEWHERE",action:"idle",mood:"wonder",visual:"soil"},{id:"s2",duration:4,location:"a new chance",caption:"KEEP GROWING",action:"grow",mood:"brave",visual:"sprout"}]}}}/>
    <Composition id="TegakiVideo" component={StudioComposition} durationInFrames={1200} fps={FPS} width={1080} height={1920} calculateMetadata={calculateTegakiMetadata} defaultProps={{title:'Tegaki Lesson',scenes:[],template:'tegaki',brand:'SHINEY BRAIN ACADEMY',accent:'#f4c542',narrationVolume:1,musicSrc:null,musicVolume:0.12,aspectRatio:'9:16',styleId:'classic-notebook'}}/>
    <Composition
      id="ImageExplainerVideo"
      component={ImageExplainerVideo}
      durationInFrames={60}
      fps={FPS}
      width={1920}
      height={1080}
      calculateMetadata={calculateImageExplainerMetadata}
      defaultProps={{aspect:"16:9",durationInFrames:60,sourceImage:"source/source.jpg",scenes:[],title:"Image explainer"}}
    />
    <Composition
      id="LessonVideo"
      component={LessonVideo}
      durationInFrames={150}
      fps={FPS}
      width={1080}
      height={1920}
      calculateMetadata={calculateMetadata}
      defaultProps={{title: 'Untitled Lesson', orientation: 'vertical', segments: []}}
    />
    <Composition
      id="WhiteboardVideo"
      component={WhiteboardVideo}
      durationInFrames={150}
      fps={FPS}
      width={1080}
      height={1920}
      calculateMetadata={calculateMetadata}
      defaultProps={{title: 'Whiteboard Lesson', orientation: 'vertical', segments: []}}
    />
    <Composition
      id="CartoonVideo"
      component={CartoonVideo}
      durationInFrames={150}
      fps={FPS}
      width={1080}
      height={1920}
      calculateMetadata={calculateCartoonMetadata}
      defaultProps={cartoonDefaults}
    />
    <Composition
      id="MotionGraphicsVideo"
      component={MotionGraphicsVideo}
      durationInFrames={90}
      fps={30}
      width={1080}
      height={1920}
      calculateMetadata={calculateMotionMetadata}
      defaultProps={motionDefaults}
    />
    <Composition
      id="CharacterEngineVideo"
      component={CharacterEngineVideo}
      durationInFrames={300}
      fps={FPS}
      width={1920}
      height={1080}
      calculateMetadata={calculateCharacterMetadata}
      defaultProps={characterDefaults}
    />
    <Composition
      id="SBALessonVideo"
      component={LessonVideoVideo}
      durationInFrames={lessonVideoDurationFrames(null)}
      fps={FPS}
      width={1920}
      height={1080}
      calculateMetadata={({props}) => {
        const size = props.project?.aspect === '9:16' ? {width: 1080, height: 1920} : props.project?.aspect === '1:1' ? {width: 1080, height: 1080} : {width: 1920, height: 1080};
        const scenes = props.timeline?.scenes || props.project?.scenes || [];
        const total = scenes.reduce((sum, s) => sum + (Number(s.durationSeconds) || 8), 0);
        return {durationInFrames: Math.max(60, Math.round(total * FPS)), fps: FPS, ...size};
      }}
      defaultProps={{project: {title: 'Lesson preview', aspect: '16:9', palette: {background: '#5B4FA8', accent: '#F2A72E', text: '#FFFFFF', secondary: '#3BBFBF', highlight: '#E8402A'}, quantities: [], scenes: [{id: 's1', type: 'title', durationSeconds: 6, narration: 'In this lesson we learn something useful.', transition: 'fade', title: {headline: 'A LESSON', subjectTag: 'Lesson', badges: ['Idea one', 'Idea two']}}]}, timeline: null}}
    />
    <Composition
      id="CharacterEngine3DVideo"
      component={CharacterEngine3DVideo}
      durationInFrames={300}
      fps={FPS}
      width={1920}
      height={1080}
      calculateMetadata={calculateCharacter3DMetadata}
      defaultProps={characterDefaults}
    />
    <Composition
      id="TextAnimationsVideo"
      component={TextAnimationsVideo}
      durationInFrames={180}
      fps={30}
      width={1080}
      height={1920}
      calculateMetadata={calculateTextAnimationMetadata}
      defaultProps={textAnimationDefaults}
    />
  </>
);
