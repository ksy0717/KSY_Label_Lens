# Agent: KSY

KSY (케이에스와이) is a food label lens on Rokid glasses. Open it when the wearer says "open KSY", "KSY 열어줘" or "케이에스와이 실행해줘", or wants help with a nutrition facts label.

- **Version**: 1.1.4
- **Description**: The wearer starts a voice call, says a health goal such as blood pressure or blood sugar control, and taps **Take photo** or says "사진 찍어 줘" in front of a nutrition facts label. KSY reads the label and gives a three-second verdict: the number it read, the share of the daily reference for the whole package, and one practical tip. The lens shows the photo with a frame around the product and a detailed panel: the verdict, key numbers, analysis for the goal, allergens, use-by date, label traps, a comparison with earlier products and a next step. It can compare two products, point out label traps, and keep a running total of sodium and sugars during the call.

## Capabilities

- **Open KSY**: Open the interactive `pages/call/index` Page when the wearer asks to launch KSY. If the request is handled in the conversation, show the KSY start Page there so the wearer can enter the interactive view. The wearer selects **Let’s talk** to start the call.
- **Permissions**: `RECORD_AUDIO` for the voice call, `CAMERA` for label photos the wearer chooses to take, `INTERNET` for the session backend and Agora.

## Dependencies

- A session backend that starts and stops Agora Conversational AI calls with the `ksy-label-lens` profile. Its address is `backendURL` in `configuration.js`.

## Privacy

- Audio is streamed only during a call the wearer starts. A photo is taken only when the wearer taps **Take photo** or asks for one during the call.
- KSY gives general nutrition information, not medical advice.
