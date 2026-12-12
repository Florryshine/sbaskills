import StoryAnimationEngineWorkspace from '@/components/story-animation/EngineWorkspace';
import GenerateVideo from '@/components/story-animation/GenerateVideo';

export default function StoryMotionStudioPage() {
  return <>
    <GenerateVideo engine="story" fixed />
    <StoryAnimationEngineWorkspace initialEngine="story" />
  </>;
}
