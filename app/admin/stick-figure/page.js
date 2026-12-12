import StoryAnimationEngineWorkspace from '@/components/story-animation/EngineWorkspace';
import GenerateVideo from '@/components/story-animation/GenerateVideo';

export default function StickFigureStudioPage() {
  return <>
    <GenerateVideo engine="stick" fixed />
    <StoryAnimationEngineWorkspace initialEngine="stick" />
  </>;
}
