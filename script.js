const socket = io();

// Chat elements
const form = document.getElementById('form');
const input = document.getElementById('input');
const messages = document.getElementById('messages');

form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (input.value) {
    socket.emit('chat message', input.value);
    addMessage(input.value, 'self');
    input.value = '';
  }
});

socket.on('chat message', (msg) => addMessage(msg, 'other'));

function addMessage(msg, type) {
  const item = document.createElement('div');
  item.textContent = msg;
  item.classList.add(type);
  messages.appendChild(item);
  messages.scrollTop = messages.scrollHeight;
}

// Video elements
const localVideo = document.getElementById('localVideo');
const videosContainer = document.getElementById('videos');
let localStream;
const peers = {}; // Peer connections by socket ID

const config = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const roomName = new URLSearchParams(window.location.search).get('room') || 'default-room';
document.getElementById('room-id').textContent = roomName;

// -----------------
// Get media
// -----------------
navigator.mediaDevices.getUserMedia({ video: true, audio: true })
  .then(stream => {
    localVideo.srcObject = stream;
    localStream = stream;
    socket.emit('join room', roomName);
  })
  .catch(err => console.error('Error accessing media devices:', err));

// -----------------
// WebRTC signaling
// -----------------
socket.on('user-joined', userId => {
  const pc = createPeerConnection(userId);
  peers[userId] = pc;
  localStream.getTracks().forEach(track => pc.addTrack(track, localStream));

  pc.createOffer()
    .then(offer => pc.setLocalDescription(offer))
    .then(() => socket.emit('signal', { target: userId, sdp: pc.localDescription }));
});

socket.on('signal', async data => {
  const { sender, sdp, ice } = data;

  if (!peers[sender]) {
    peers[sender] = createPeerConnection(sender);
    localStream.getTracks().forEach(track => peers[sender].addTrack(track, localStream));
  }

  const pc = peers[sender];

  if (sdp) {
    if (sdp.type === 'offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('signal', { target: sender, sdp: pc.localDescription });
    } else if (sdp.type === 'answer') {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    }
  } else if (ice) {
    await pc.addIceCandidate(new RTCIceCandidate(ice));
  }
});

socket.on('user-left', userId => {
  if (peers[userId]) {
    peers[userId].close();
    delete peers[userId];
  }
  const videoElem = document.getElementById(`video-${userId}`);
  if (videoElem) videoElem.parentElement.remove();
});

// -----------------
// Create PeerConnection & dynamic video
// -----------------
function createPeerConnection(userId) {
  const pc = new RTCPeerConnection(config);

  // Create remote video element
  const videoCard = document.createElement('div');
  videoCard.classList.add('video-card');
  const remoteVideo = document.createElement('video');
  remoteVideo.id = `video-${userId}`;
  remoteVideo.autoplay = true;
  remoteVideo.playsInline = true;

  const nameTag = document.createElement('span');
  nameTag.classList.add('participant-name');
  nameTag.textContent = `User ${userId}`;

  videoCard.appendChild(remoteVideo);
  videoCard.appendChild(nameTag);
  videosContainer.appendChild(videoCard);

  pc.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
    monitorAudioLevel(remoteVideo); // Highlight active speaker
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) socket.emit('signal', { target: userId, ice: event.candidate });
  };

  return pc;
}

// -----------------
// Active speaker monitoring
// -----------------
function monitorAudioLevel(remoteVideo) {
  const audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(remoteVideo.srcObject);
  const analyser = audioContext.createAnalyser();
  source.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);

  function checkVolume() {
    analyser.getByteFrequencyData(data);
    const sum = data.reduce((a, b) => a + b, 0);
    if (sum > 2000) remoteVideo.parentElement.classList.add('active-speaker');
    else remoteVideo.parentElement.classList.remove('active-speaker');
    requestAnimationFrame(checkVolume);
  }
  checkVolume();
}

// -----------------
// Controls: Mute, Video, Screen, Leave
// -----------------
const muteBtn = document.getElementById('mute-btn');
const videoBtn = document.getElementById('video-btn');
const screenBtn = document.getElementById('screen-btn');
const leaveBtn = document.getElementById('leave-btn');

let isMuted = false;
let isVideoOff = false;
let isScreenSharing = false;
let screenStream;

muteBtn.addEventListener('click', () => {
  isMuted = !isMuted;
  localStream.getAudioTracks()[0].enabled = !isMuted;
  muteBtn.textContent = isMuted ? '🔇' : '🎤';
});

videoBtn.addEventListener('click', () => {
  isVideoOff = !isVideoOff;
  localStream.getVideoTracks()[0].enabled = !isVideoOff;
  videoBtn.textContent = isVideoOff ? '📷❌' : '📹';
});

screenBtn.addEventListener('click', async () => {
  if (!isScreenSharing) {
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      Object.values(peers).forEach(pc => {
        const sender = pc.getSenders().find(s => s.track.kind === 'video');
        sender.replaceTrack(screenTrack);
      });
      screenTrack.onended = stopScreenShare;
      isScreenSharing = true;
      screenBtn.textContent = '🛑 Screen';
    } catch (err) {
      console.error('Error sharing screen:', err);
    }
  } else stopScreenShare();
});

function stopScreenShare() {
  if (!screenStream) return;
  Object.values(peers).forEach(pc => {
    const sender = pc.getSenders().find(s => s.track.kind === 'video');
    sender.replaceTrack(localStream.getVideoTracks()[0]);
  });
  screenStream.getTracks().forEach(track => track.stop());
  isScreenSharing = false;
  screenBtn.textContent = '🖥️';
}

leaveBtn.addEventListener('click', () => {
  Object.values(peers).forEach(pc => pc.close());
  socket.disconnect();
  window.location.href = '/';
});
