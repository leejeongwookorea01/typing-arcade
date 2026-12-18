// 단어 목록. 단어를 추가/수정하려면 이 배열에 넣으면 됩니다.
window.Words = (function () {
  var ko = [
    '사과', '바나나', '포도', '수박', '딸기', '복숭아', '귤', '참외', '자두', '체리',
    '학교', '교실', '칠판', '책상', '의자', '연필', '지우개', '공책', '가방', '필통',
    '선생님', '친구', '방학', '시험', '숙제', '급식', '운동장', '도서관', '체육관', '음악실',
    '눈사람', '눈싸움', '겨울', '썰매', '장갑', '목도리', '털모자', '스키', '고드름', '함박눈',
    '강아지', '고양이', '토끼', '호랑이', '사자', '코끼리', '기린', '펭귄', '다람쥐', '거북이',
    '하늘', '바다', '구름', '바람', '무지개', '번개', '태양', '별빛', '달님', '노을',
    '컴퓨터', '키보드', '마우스', '모니터', '프린터', '스피커', '인터넷', '게임', '타자', '화면',
    '자동차', '자전거', '기차', '비행기', '버스', '지하철', '택시', '로켓', '배낭', '여행',
    '피자', '치킨', '떡볶이', '김밥', '라면', '햄버거', '아이스크림', '초콜릿', '과자', '우유',
    '축구', '야구', '농구', '배구', '수영', '달리기', '줄넘기', '태권도', '피구', '탁구',
    '봄날', '여름', '가을', '단풍', '꽃잎', '나무', '숲속', '산책', '소풍', '캠핑',
    '대한민국', '서울', '부산', '제주도', '한강', '독도', '태극기', '무궁화', '한글', '세종대왕',
    '행복', '용기', '희망', '사랑', '우정', '약속', '노력', '도전', '승리', '최고',
    '피아노', '기타', '바이올린', '드럼', '노래', '춤추기', '그림', '사진', '영화', '만화',
    '우주', '지구', '화성', '은하수', '외계인', '공룡', '보물', '해적', '마법사', '용사'
  ];

  var en = [
    'apple', 'banana', 'grape', 'lemon', 'melon', 'peach', 'cherry', 'orange', 'mango', 'berry',
    'school', 'class', 'desk', 'chair', 'pencil', 'eraser', 'paper', 'book', 'ruler', 'teacher',
    'snow', 'winter', 'cold', 'ice', 'sled', 'glove', 'scarf', 'frost', 'storm', 'snowman',
    'dog', 'cat', 'rabbit', 'tiger', 'lion', 'zebra', 'monkey', 'panda', 'eagle', 'turtle',
    'sky', 'ocean', 'cloud', 'wind', 'rain', 'sun', 'moon', 'star', 'river', 'forest',
    'computer', 'mouse', 'screen', 'game', 'type', 'click', 'enter', 'space', 'shift', 'robot',
    'car', 'bike', 'train', 'plane', 'bus', 'rocket', 'ship', 'truck', 'boat', 'road',
    'pizza', 'bread', 'cake', 'candy', 'juice', 'milk', 'water', 'cookie', 'salad', 'soup',
    'soccer', 'tennis', 'swim', 'jump', 'run', 'throw', 'catch', 'kick', 'team', 'score',
    'happy', 'brave', 'smart', 'quick', 'funny', 'lucky', 'super', 'magic', 'power', 'hero',
    'music', 'piano', 'drum', 'song', 'dance', 'movie', 'photo', 'color', 'draw', 'paint',
    'earth', 'space', 'planet', 'alien', 'dragon', 'castle', 'king', 'queen', 'knight', 'sword',
    'friend', 'family', 'house', 'garden', 'flower', 'tree', 'green', 'yellow', 'purple', 'white'
  ];

  var lists = { ko: ko, en: en };

  // 방어 문장 (인터넷 대전): 짧은 문장, 치면 방패를 들어요
  var shields = {
    ko: [
      '눈덩이 따위 무섭지 않아', '방패를 높이 들어라', '나는 끄떡없다', '단단한 얼음 방패',
      '한 발짝도 물러서지 마', '겨울은 나의 편이야', '오늘은 내가 이긴다', '막아라 막아',
      '차가운 바람이 분다', '눈사람도 나를 돕는다', '절대 맞지 않을 거야', '튼튼한 방패 준비',
      '눈 오는 날은 즐거워', '침착하게 막아내자', '내 방패는 최고야', '꽁꽁 언 얼음벽',
      '하나도 안 아프지롱', '방어 태세 완료', '눈싸움의 달인', '조심조심 막아보자'
    ],
    en: [
      'shield up now', 'you cannot hit me', 'ice wall rises', 'stay strong and calm',
      'block that snow', 'winter is on my side', 'not today friend', 'my shield is ready',
      'cold wind blows', 'nothing gets through', 'hold the line', 'safe behind ice',
      'snow cannot stop me', 'brave and strong', 'guard is up', 'try again later',
      'frozen wall of ice', 'stand your ground', 'super shield on', 'no hit for you'
    ]
  };

  // 최근에 나온 단어는 피해서 뽑는 출제기
  function Picker(lang, source) {
    var src = source || lists;
    var list = src[lang] || src.ko;
    var recent = [];
    this.next = function () {
      var w, guard = 0;
      do {
        w = list[Math.floor(Math.random() * list.length)];
        guard++;
      } while (recent.indexOf(w) >= 0 && guard < 50);
      recent.push(w);
      if (recent.length > Math.min(30, list.length - 1)) recent.shift();
      return w;
    };
  }

  return { lists: lists, shields: shields, Picker: Picker };
})();
