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
const home=$("homeView"),detail=$("detailView"),conversation=$("conversationSection"),categorySection=document.querySelector(".category-section"),historyPage=$("historyPage");
let previousView="home";
function showPreviousView(){document.body.classList.remove("conversation-mode");conversation.hidden=true;historyPage.hidden=true;home.hidden=previousView!=="home";detail.hidden=previousView!=="detail";categorySection.hidden=previousView==="detail";window.scrollTo({top:0,behavior:"smooth"})}
let chatHistory=[];
let activeChatId=null;
try{chatHistory=JSON.parse(localStorage.getItem("genie-conversations")||"[]");if(!Array.isArray(chatHistory))chatHistory=[];}catch(e){chatHistory=[];}
function saveChatHistory(){try{localStorage.setItem("genie-conversations",JSON.stringify(chatHistory.slice(0,40)));}catch(e){toast("This browser could not save conversation history.");}}
function renderChatHistory(){
 const host=$("conversationHistory");if(!host)return;
 host.replaceChildren();
 if(!chatHistory.length){const p=document.createElement("p");p.className="history-empty";p.textContent="Your conversations will appear here.";host.append(p);return;}
 chatHistory.slice().sort((a,b)=>b.updatedAt-a.updatedAt).forEach(chat=>{
  const b=document.createElement("button");b.className="history-item";b.type="button";
  const title=document.createElement("span");title.textContent=chat.title||"New conversation";
  const date=document.createElement("small");date.textContent=new Date(chat.updatedAt).toLocaleDateString();
  b.append(title,date);b.addEventListener("click",()=>loadChat(chat.id));host.append(b);
 });
}
function startNewChat(){
 activeChatId="chat-"+Date.now()+"-"+Math.random().toString(36).slice(2,7);
 const chat={id:activeChatId,title:"New conversation",updatedAt:Date.now(),messages:[]};
 chatHistory.unshift(chat);saveChatHistory();renderChatHistory();
 $("conversationMessages").replaceChildren();
 const welcome=document.createElement("p");welcome.className="genie-message";welcome.textContent="✦ Hello. What would you like to explore today?";$("conversationMessages").append(welcome);
}
function beginFreshChat(){previousView="home";startNewChat();openConversation();$("messageInput").value="";resizeDraft();updateComposerState();}
function loadChat(id){
 closeHistoryDrawer();
 const chat=chatHistory.find(item=>item.id===id);if(!chat)return;
 activeChatId=id;$("conversationMessages").replaceChildren();
 chat.messages.forEach(item=>{const p=document.createElement("p");p.className=item.role==="user"?"user-message":"genie-message";p.textContent=item.text;$("conversationMessages").append(p);});
 previousView="home";openConversation();
}
function openConversation(){if(!activeChatId||!chatHistory.some(c=>c.id===activeChatId))startNewChat();home.hidden=true;detail.hidden=true;historyPage.hidden=true;categorySection.hidden=true;conversation.hidden=false;document.body.classList.add("conversation-mode");$("conversationMessages").scrollTop=$("conversationMessages").scrollHeight}
renderChatHistory();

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
let selectedMediaFile=null;let selectedMediaUrl=null;const sentMediaFiles=new WeakMap();
$("uploadButton").addEventListener("click",()=>$("mediaInput").click());
$("mediaInput").addEventListener("change",e=>{const file=e.target.files?.[0];if(!file)return;if(!file.type.startsWith("image/")&&!file.type.startsWith("video/")){toast("Choose an image or video.");return}selectedMediaFile=file;if(selectedMediaUrl)URL.revokeObjectURL(selectedMediaUrl);selectedMediaUrl=URL.createObjectURL(file);const media=document.createElement(file.type.startsWith("image/")?"img":"video");media.alt="Selected attachment preview";if(media.tagName==="VIDEO"){media.controls=true;media.playsInline=true;media.muted=true;media.preload="metadata";applyVideoPoster(media,selectedMediaUrl)}media.src=selectedMediaUrl;media.className="preview-media";media.addEventListener("click",()=>openMediaViewer(media));$("previewContent").replaceChildren(media);$("inlineMediaPreview").hidden=false;updateComposerState();toast("Attachment ready. Add a message or tap send.");});
$("clearPreview").addEventListener("click",()=>{selectedMediaFile=null;selectedMediaUrl=null;$("messageInput").placeholder="Ask anything…";$("previewContent").replaceChildren();$("inlineMediaPreview").hidden=true;$("mediaInput").value="";updateComposerState()});
$("openCamera").addEventListener("click",()=>$("cameraInput").click());
$("cameraInput").addEventListener("change",e=>{const file=e.target.files?.[0];if(!file)return;selectedMediaFile=file;if(selectedMediaUrl)URL.revokeObjectURL(selectedMediaUrl);selectedMediaUrl=URL.createObjectURL(file);const img=document.createElement("img");img.src=selectedMediaUrl;img.alt="Camera photo preview";img.className="preview-media";img.addEventListener("click",()=>openMediaViewer(img));$("previewContent").replaceChildren(img);$("inlineMediaPreview").hidden=false;updateComposerState();openConversation();toast("Photo ready. Add a message or tap send.");});
let activeRecognition=null;
let recognitionFinalText="";
let recognitionOriginalDraft="";
let recordingStartedAt=0;
let recognitionKeepDraft="";
let recognitionWasCancelled=false;
const micButton=$("voiceButton");
const cancelRecordingButton=$("cancelRecordingButton");
const composerForm=$("messageForm");
const messageInput=$("messageInput");
function applyVideoPoster(video,url){
 video.preload="auto";let captured=false;
 const capture=()=>{if(captured)return;try{if(video.videoWidth&&video.videoHeight){const canvas=document.createElement("canvas");canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);video.setAttribute("poster",canvas.toDataURL("image/jpeg",.9));captured=true;}}catch(e){}};
 video.addEventListener("loadeddata",capture);video.addEventListener("seeked",capture);
 video.addEventListener("loadedmetadata",()=>{try{if(Number.isFinite(video.duration)&&video.duration>0)video.currentTime=Math.min(.2,video.duration/3);}catch(e){}});
 if(video.readyState>=2)capture();
}
function updateComposerState(){
  const hasContent=!!messageInput.value.trim()||!!selectedMediaFile;
  composerForm.classList.toggle("has-text",hasContent);
  $("sendButton")?.setAttribute("aria-label",selectedMediaFile&&!messageInput.value.trim()?"Send attachment":"Send message");
  $("sendButton")?.classList.toggle("ready",hasContent);
}
messageInput.addEventListener("input",updateComposerState);
function finishDictationUI(){
  micButton.classList.remove("recording");
  micButton.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"></path></svg>';
  micButton.setAttribute("aria-label","Start dictation");
  cancelRecordingButton.hidden=true;
  activeRecognition=null;
  updateComposerState();
}
function stopDictation(){
  if(!activeRecognition)return;
  // Preserve the words currently visible in the draft when Stop is pressed.
  recognitionKeepDraft=messageInput.value;
  recognitionWasCancelled=false;
  try{activeRecognition.stop()}catch(e){finishDictationUI()}
}
micButton.addEventListener("click",()=>{
  if(activeRecognition){stopDictation();return}
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SpeechRecognition){toast("Voice dictation is not supported in this browser. Please type your message.");return}
  const recognition=new SpeechRecognition();
  activeRecognition=recognition;
  recognitionFinalText="";
  recognitionOriginalDraft=messageInput.value.trim();
  recognitionKeepDraft=recognitionOriginalDraft;
  recognitionWasCancelled=false;
  recordingStartedAt=Date.now();
  recognition.lang=navigator.language||"en-US";
  recognition.interimResults=true;
  recognition.continuous=false;
  recognition.maxAlternatives=1;
  let acceptedFinal=false;
  recognition.onresult=e=>{
    if(!activeRecognition||acceptedFinal)return;
    let latestFinal="";
    let interim="";
    for(let i=e.resultIndex;i<e.results.length;i++){
      const phrase=(e.results[i][0]?.transcript||"").trim();
      if(e.results[i].isFinal&&phrase)latestFinal=phrase;
      else if(!e.results[i].isFinal&&phrase)interim=phrase;
    }
    if(latestFinal){
      acceptedFinal=true;
      recognitionFinalText=latestFinal;
      messageInput.value=[recognitionOriginalDraft,recognitionFinalText].filter(Boolean).join(" ");
      resizeDraft();updateComposerState();
      try{recognition.stop()}catch(e){}
    } else if(interim && !recognitionFinalText){
      // Interim words are shown only in the draft; they are never sent automatically.
      messageInput.value=[recognitionOriginalDraft,interim].filter(Boolean).join(" ");
      resizeDraft();updateComposerState();
    }
  };
  recognition.onerror=e=>{
    if(e.error!=="aborted")toast(e.error==="no-speech"?"No speech was detected. Tap the mic and try again.":"Microphone or speech recognition failed. Check permission and try again.");
  };
  recognition.onend=()=>{
    if(acceptedFinal && recognitionFinalText){
      messageInput.value=[recognitionOriginalDraft,recognitionFinalText].filter(Boolean).join(" ");
    } else if(!recognitionWasCancelled) {
      // Stopping preserves the latest visible transcript, including the last interim words.
      messageInput.value=recognitionKeepDraft||messageInput.value||recognitionOriginalDraft;
    }
    finishDictationUI();resizeDraft();
  };
  try{
    recognition.start();
    micButton.classList.add("recording");
    micButton.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"></rect></svg>';
    micButton.setAttribute("aria-label","Stop recording");
    cancelRecordingButton.hidden=false;
    toast("Recording. Tap the square to stop, or × to cancel.");
  }catch(e){finishDictationUI();toast("Could not start the microphone. Try again.");}
});
cancelRecordingButton.addEventListener("click",()=>{
  recognitionWasCancelled=true;
  if(activeRecognition){try{activeRecognition.abort()}catch(e){}}
  messageInput.value=recognitionOriginalDraft;
  finishDictationUI();resizeDraft();toast("Recording cancelled.");
});
function openDirectVoiceMode(){
  if(activeRecognition){activeRecognition.stop();activeRecognition=null;}
  previousView="home";openConversation();
  toast("Live voice conversation will be activated when the Genie AI voice service is connected. You can dictate a message with the microphone beside the message box.");
}
$("voiceChatButton").addEventListener("click",openDirectVoiceMode);
function openHistoryPage(){historyPage.hidden=false;document.body.classList.add("history-open");renderChatHistory();}
function closeHistoryDrawer(){historyPage.hidden=true;document.body.classList.remove("history-open");}
function openMediaViewer(media){
 const viewer=$("mediaViewer"),stage=$("mediaViewerStage");if(!viewer||!stage)return;
 const copy=document.createElement(media.tagName==="VIDEO"?"video":"img");copy.src=media.currentSrc||media.src;copy.className="viewer-media";
 if(copy.tagName==="VIDEO"){copy.controls=true;copy.playsInline=true;copy.preload="auto";if(media.poster)copy.poster=media.poster;}else copy.alt="Opened attachment";
 stage.replaceChildren(copy);viewer.hidden=false;
 const source=sentMediaFiles.get(media)||{file:selectedMediaFile,url:media.src};
 $("editMediaButton").onclick=()=>{
  if(!source.file){viewer.hidden=true;toast("This attachment can be viewed, but its original file is no longer available to edit after a page refresh.");return;}
  selectedMediaFile=source.file;selectedMediaUrl=source.url;
  const p=document.createElement(source.file.type.startsWith("video/")?"video":"img");p.src=source.url;p.className="preview-media";p.alt="Attachment ready to edit";
  if(p.tagName==="VIDEO"){p.controls=true;p.playsInline=true;p.muted=true;p.preload="auto";applyVideoPoster(p,source.url);}
  p.addEventListener("click",()=>openMediaViewer(p));$("previewContent").replaceChildren(p);$("inlineMediaPreview").hidden=false;
  $("messageInput").placeholder="Tell Genie how to edit this…";updateComposerState();viewer.hidden=true;
  toast("Attachment returned to the composer. Use text, dictation or voice controls to describe the edit.");
 };
}
$("closeMediaViewer")?.addEventListener("click",()=>{$("mediaViewer").hidden=true;});
$("historyButton").addEventListener("click",openHistoryPage);
$("newChatButton").addEventListener("click",beginFreshChat);
$("historyNewChatButton").addEventListener("click",beginFreshChat);
$("openHistoryButton").addEventListener("click",openHistoryPage);
$("closeHistoryPage").addEventListener("click",closeHistoryDrawer);
$("historyScrim").addEventListener("click",closeHistoryDrawer);
document.querySelectorAll("[data-history-tool]").forEach(button=>button.addEventListener("click",()=>toast(button.dataset.historyTool+" will be connected as this feature is built.")));
$("messageForm").addEventListener("submit",e=>{e.preventDefault();if(activeRecognition){stopDictation();toast("Recording stopped. Check the words, then tap send.");return;}const value=$("messageInput").value.trim();if(!value&&!selectedMediaFile)return;if(!conversation.hidden){addUserMessage(value,selectedMediaFile,selectedMediaUrl)}else{previousView=home.hidden?"detail":"home";openConversation();addUserMessage(value,selectedMediaFile,selectedMediaUrl)}$("messageInput").value="";selectedMediaFile=null;$("messageInput").placeholder="Ask anything…";/* Keep the local media URL alive so the sent video remains playable in this session. */selectedMediaUrl=null;$("previewContent").replaceChildren();$("inlineMediaPreview").hidden=true;$("mediaInput").value="";resizeDraft();updateComposerState();toast("Message added to this conversation. AI service is not connected yet.")});
function addUserMessage(value,file=null,mediaUrl=null){
 const msg=document.createElement("div");msg.className="user-message message-entry";if(value){const text=document.createElement("span");text.className="message-text";text.textContent=value;msg.append(text);}if(file&&mediaUrl){const media=document.createElement(file.type.startsWith("image/")?"img":"video");media.src=mediaUrl;media.className="sent-media";media.alt="Attached media";if(media.tagName==="VIDEO"){media.controls=true;media.playsInline=true;media.preload="auto";applyVideoPoster(media,mediaUrl);}sentMediaFiles.set(media,{file,url:mediaUrl});media.addEventListener("click",()=>openMediaViewer(media));msg.append(media);} $("conversationMessages").append(msg);
 let chat=chatHistory.find(c=>c.id===activeChatId);
 if(!chat){startNewChat();chat=chatHistory.find(c=>c.id===activeChatId);}
 chat.messages.push({role:"user",text:value});
 if(chat.title==="New conversation")chat.title=value.length>48?value.slice(0,48)+"…":value;
 chat.updatedAt=Date.now();saveChatHistory();renderChatHistory();
 requestAnimationFrame(()=>{$("conversationMessages").scrollTop=$("conversationMessages").scrollHeight});
}
