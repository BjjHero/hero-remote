import { expect, it } from 'vitest';
import { voiceCommand, voicePlan, youtubeQuery } from '../src/services/voice';

it('matches one complete command', () => {
  expect(voiceCommand(' Volume   UP! ')).toBe('VOLUME_UP');
  expect(voiceCommand('Open YouTube.')).toBe('YOUTUBE');
  expect(voiceCommand('number nine')).toBe('DIGIT_9');
  expect(voiceCommand('pause')).toBe('PLAY_PAUSE');
  expect(voiceCommand('okay')).toBe('OK');
});

it('ignores negations, multiple commands, power and unknown phrases', () => {
  for (const text of ["don't go home", 'up down', 'power', 'turn off', 'constructor', '']) {
    expect(voiceCommand(text)).toBeUndefined();
  }
});

it('handles counted commands and natural phrases', () => {
  expect(voicePlan('Please move right twice, then select.')).toEqual({keys:['RIGHT','RIGHT','OK']});
  expect(voicePlan('Turn up the volume by five')).toEqual({keys:Array(5).fill('VOLUME_UP')});
  expect(voicePlan('Lower the volume 2 steps')).toEqual({keys:['VOLUME_DOWN','VOLUME_DOWN']});
  expect(voicePlan('Go back three times and then go home')).toEqual({keys:['BACK','BACK','BACK','HOME']});
  expect(voicePlan('Channel zero one five')).toEqual({keys:['DIGIT_0','DIGIT_1','DIGIT_5']});
  expect(voicePlan('Switch to channel 105')).toEqual({keys:['DIGIT_1','DIGIT_0','DIGIT_5']});
  expect(voicePlan('resume the video')).toEqual({keys:['PLAY_PAUSE']});
});
it('rejects unsafe or incomplete sequences before sending', () => {
  for (const phrase of ['right then turn off','volume up by 0','go home then nope','pause twice',
    'left 11 times','up 8 then down 5','channel 12345','home then up then left then right then back',
    'do not open apps','volume up then open netflix','go home then power','volume down by -3']) {
    expect(voicePlan(phrase)).toBeUndefined();
  }
});
it('separates named shortcuts, YouTube titles and remote keys', () => {
  expect(voicePlan('Open apps')).toBe('APPS');
  expect(voicePlan('Open Netflix')).toEqual({favorite:'netflix'});
  expect(voicePlan('Open YouTube')).toBe('YOUTUBE');
  expect(youtubeQuery('Play Go Home on YouTube')).toBe('Go Home');
  expect(youtubeQuery('Search YouTube for Focus and Study')).toBe('Focus and Study');
  expect(youtubeQuery('Play')).toBeUndefined();
});
