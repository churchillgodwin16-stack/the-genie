const categories={
space:{title:"My Space",icon:"⌂",description:"Your personal world. Save your people, contacts, pictures, documents and memories. Let your Genie get to know you.",prompts:["Help me organise my personal space.","I want to save a contact and remember who they are.","Find a document or picture I saved."]},
see:{title:"See something",icon:"◉",description:"Show your Genie an object, a place or something happening around you.",prompts:["What is this object?","Describe what you can see in this picture.","What is happening around me?"]},
read:{title:"Read something",icon:"▤",description:"Capture writing on pages, signs, screens and documents.",prompts:["Read this page for me.","Explain this document simply.","What does this sign say?"]},
find:{title:"Find something",icon:"⌕",description:"Identify things and explore what you are looking for.",prompts:["Help me identify this item.","What should I search for?","Compare these two items."]},
understand:{title:"Understand something",icon:"✧",description:"Get help with explanations, calculations, ideas and everyday problems.",prompts:["Explain this simply.","Help me calculate this.","Show me how to solve this problem."]},
clear:{title:"See more clearly",icon:"⊙",description:"Examine image details and compare what has changed between pictures.",prompts:["Describe the small details.","Compare these two pictures.","What has changed?"]},
ask:{title:"Ask anything",icon:"？",description:"Talk naturally with your Genie about questions, ideas or tasks.",prompts:["Help me plan my day.","Teach me something new.","I have a question."]},
remember:{title:"Remember something",icon:"◷",description:"Keep important information, observations and moments to revisit later.",prompts:["I want to save a memory.","Help me make an important note.","What information should I keep?"]}
};
const $=id=>document.getElementById(id);
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3200)}
const home=$("homeView"),detail=$("detailView"),conversation=$("conversationSection"),categorySection=document.querySelector(".category-section");
let previousView="home";
function showPreviousView(){document.body.classList.remove("conversation-mode");conversation.hidden=true;home.hidden=previousView!=="home";detail.hidden=previousView!=="detail";categorySection.hidden=previousView==="detail";window.scrollTo({top:0,behavior:"smooth"})}
function openConversation(){home.hidden=true;detail.hidden=true;categorySection.hidden=true;conversation.hidden=false;document.body.classList.add("conversation-mode");$("conversationMessages").scrollTop=$("conversationMessages").scrollHeight}
function updateKeyboardInset(){const viewport=window.visualViewport;let inset=0;if(viewport){inset=Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop);if(inset<100)inset=0}document.documentElement.style.setProperty("--keyboard-inset",inset+"px")}
if(window.visualViewport){window.visualViewport.addEventListener("resize",updateKeyboardInset);window.visualViewport.addEventListener("scroll",updateKeyboardInset)}
window.addEventListener("resize",updateKeyboardInset);
updateKeyboardInset();
function resizeDraft(){const field=$("messageInput");field.style.height="42px";field.style.height=Math.min(field.scrollHeight,Math.min(window.innerHeight*.38,220))+"px"}
$("messageInput").addEventListener("input",resizeDraft);
$("messageInput").addEventListener("focus",()=>{if(conversation.hidden)openConversation();requestAnimationFrame(()=>{updateKeyboardInset();const messages=$("conversationMessages");messages.scrollTop=messages.scrollHeight})});
$("messageInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("messageForm").requestSubmit()}});
document.querySelectorAll("[data-category]").forEach(button=>button.addEventListener("click",()=>{const item=categories[button.dataset.category];previousView="detail";$("detailIcon").textContent=item.icon;$("detailTitle").textContent=item.title;$("detailDescription").textContent=item.description;$("promptList").replaceChildren(...item.prompts.map(prompt=>{const b=document.createElement("button");b.className="prompt-item";b.textContent=prompt;b.addEventListener("click",()=>{$("messageInput").value=prompt;openConversation();$("messageInput").focus()});return b}));home.hidden=true;categorySection.hidden=true;conversation.hidden=true;detail.hidden=false;window.scrollTo({top:0,behavior:"smooth"})}));
$("backHome").addEventListener("click",()=>{detail.hidden=true;home.hidden=false;categorySection.hidden=false;previousView="home";window.scrollTo({top:0,behavior:"smooth"})});
$("startChat").addEventListener("click",openConversation);
$("closeConversation").addEventListener("click",showPreviousView);
$("inboxButton").addEventListener("click",()=>toast("Your Genie inbox will be built in a later stage."));
$("profileButton").addEventListener("click",()=>toast("Your Genie profile and sign-in will be built in a later stage."));
const themeButton=$("themeButton");
function applyTheme(theme){document.body.classList.toggle("theme-light",theme==="light");themeButton.textContent=theme==="light"?"☾":"☼";themeButton.setAttribute("aria-label",theme==="light"?"Switch to dark theme":"Switch to light theme");themeButton.title=theme==="light"?"Switch to dark theme":"Switch to light theme";}
let savedTheme=null;try{savedTheme=localStorage.getItem("genie-theme")}catch(e){}
applyTheme(savedTheme||(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"));
themeButton.addEventListener("click",()=>{const next=document.body.classList.contains("theme-light")?"dark":"light";applyTheme(next);try{localStorage.setItem("genie-theme",next)}catch(e){}});
$("uploadButton").addEventListener("click",()=>$("mediaInput").click());
$("mediaInput").addEventListener("change",e=>{const file=e.target.files?.[0];if(!file)return;const url=URL.createObjectURL(file);let media;if(file.type.startsWith("image/")){media=document.createElement("img");media.alt="Selected image preview";}else if(file.type.startsWith("video/")){media=document.createElement("video");media.controls=true;media.playsInline=true;}else{toast("Choose an image or video.");return}media.src=url;media.className="preview-media";$("previewContent").replaceChildren(media);$("previewArea").hidden=false;toast("Preview ready: "+file.name)});
$("clearPreview").addEventListener("click",()=>{$("previewContent").replaceChildren();$("previewArea").hidden=true;$("mediaInput").value=""});
$("openCamera").addEventListener("click",async()=>{if(!navigator.mediaDevices?.getUserMedia){toast("Camera unavailable here. Please use the + button to upload.");return}let stream;try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});const video=document.createElement("video");video.className="preview-media";video.autoplay=true;video.playsInline=true;video.muted=true;video.srcObject=stream;$("previewContent").replaceChildren(video);const controls=document.createElement("div");controls.style.cssText="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:12px";const voiceOnly=document.createElement("button");voiceOnly.className="primary-button";voiceOnly.textContent="Use voice only";voiceOnly.onclick=()=>{stream.getTracks().forEach(track=>track.stop());$("previewContent").replaceChildren();$("previewArea").hidden=true;openDirectVoiceMode()};const capture=document.createElement("button");capture.className="primary-button";capture.textContent="Take photo";capture.style.marginTop="0";capture.onclick=()=>{if(!video.videoWidth){toast("Camera is still starting. Try again in a moment.");return}const canvas=document.createElement("canvas");canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext("2d").drawImage(video,0,0);const image=document.createElement("img");image.className="preview-media";image.alt="Captured photo";image.src=canvas.toDataURL("image/jpeg",.9);$("previewContent").replaceChildren(image);stream.getTracks().forEach(track=>track.stop());toast("Photo captured on this device.")};controls.append(capture,voiceOnly);$("previewContent").append(controls);$("previewArea").hidden=false;await video.play().catch(()=>{});toast("Camera opened. Allow camera permission if asked.");}catch(error){if(stream)stream.getTracks().forEach(track=>track.stop());toast(error.name==="NotAllowedError"?"Camera permission was blocked. Allow it in your browser settings and try again.":"Could not open the camera here. Use + to upload a picture.");}});
let activeRecognition=null;
$("voiceButton").addEventListener("click",()=>{
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SpeechRecognition){toast("Voice dictation is not supported in this browser. Please type your message.");return}
  if(activeRecognition){activeRecognition.stop();return}
  const recognition=new SpeechRecognition();activeRecognition=recognition;
  const originalDraft=$("messageInput").value.trim();
  recognition.lang=navigator.language||"en-US";
  recognition.interimResults=false;
  recognition.continuous=false;
  recognition.maxAlternatives=1;
  recognition.onresult=e=>{
    let finalText="";
    for(let i=0;i<e.results.length;i++){
      if(e.results[i].isFinal) finalText=e.results[i][0].transcript.trim();
    }
    if(finalText){
      $("messageInput").value=[originalDraft,finalText].filter(Boolean).join(originalDraft?" ":"");
      resizeDraft();
    }
  };
  recognition.onerror=e=>toast(e.error==="no-speech"?"No speech was detected. Tap the microphone and try again.":"Microphone access or speech recognition failed. Check microphone permission.");
  recognition.onend=()=>{activeRecognition=null;$("voiceButton").classList.remove("recording");$("voiceButton").setAttribute("aria-label","Dictate a message");};
  try{recognition.start();$("voiceButton").classList.add("recording");$("voiceButton").setAttribute("aria-label","Stop dictation");toast("Listening for one spoken message. Pause when you finish.");}
  catch(e){activeRecognition=null;toast("Could not start the microphone. Try again.");}
});
function openDirectVoiceMode(){
  if(activeRecognition){activeRecognition.stop();activeRecognition=null;}
  previousView="home";openConversation();
  toast("Live voice conversation will be activated when the Genie AI voice service is connected. You can dictate a message with the microphone beside the message box.");
}
$("directVoiceButton").addEventListener("click",openDirectVoiceMode);
$("messageForm").addEventListener("submit",e=>{e.preventDefault();const value=$("messageInput").value.trim();if(!value)return;if(!conversation.hidden){addUserMessage(value)}else{previousView=home.hidden?"detail":"home";openConversation();addUserMessage(value)}$("messageInput").value="";resizeDraft();toast("Message displayed. AI service is not connected yet.")});
function addUserMessage(value){const msg=document.createElement("p");msg.className="user-message";msg.textContent=value;$("conversationMessages").append(msg);requestAnimationFrame(()=>{$("conversationMessages").scrollTop=$("conversationMessages").scrollHeight})}
