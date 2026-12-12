import StoryAnimationEngineWorkspace from '@/components/story-animation/EngineWorkspace';
import GenerateVideo from '@/components/story-animation/GenerateVideo';

export default function Zach3DStudioPage() {
  return <>
    <GenerateVideo engine="zach" fixed />
    <StoryAnimationEngineWorkspace initialEngine="zach" />
  </>;
}
