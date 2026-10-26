// Interface dictionaries. Russian is the language we actually read; English and
// Chinese are there so the plugin is not a one-locale artefact.
//
// Every key must exist in all three: `test/locales.test.mjs` compares the key sets,
// because a missing key is the failure mode that only shows up on somebody else's
// screen.

export const NS = 'dsh-assistants';

export const en = {
  'nav.title': 'Assistants',
  'tabs.assistants': 'Assistants',
  'tabs.users': 'Virtual users',
  'tabs.rulesAssistants': 'Assistant rules',
  'tabs.rulesUsers': 'User rules',
  'tabs.sessions': 'Sessions',

  'common.save': 'Save',
  'common.saving': 'Saving…',
  'common.saved': 'Saved',
  'common.add': 'Add',
  'common.remove': 'Remove',
  'common.up': 'Move up',
  'common.down': 'Move down',
  'common.none': '— none —',
  'common.empty': 'Nothing here yet',
  'common.default': 'default',
  'common.loading': 'Loading…',
  'common.error': 'Something went wrong',

  'assistant.id': 'Id',
  'assistant.name': 'Name',
  'assistant.icon': 'Icon',
  'assistant.prompt': 'Prompt',
  'assistant.notes': 'General notes',
  'assistant.memory': 'What this assistant knows about this user',
  'assistant.new': 'New assistant',

  'user.id': 'Id',
  'user.name': 'Name',
  'user.prompt': 'Prompt',
  'user.facts': 'Facts about this person',
  'user.permission': 'Access mode',
  'user.memory': 'How this user wants this assistant to answer',
  'user.new': 'New virtual user',

  'rule.assignRequired': 'Choose whom this rule assigns.',
  'rule.assignInvalid': 'Id may only contain letters, digits, dashes and underscores.',
  'rule.transportInvalid': 'Unknown transport.',
  'rule.regexpInvalid': 'The regular expression is not valid.',
  'rule.transport': 'Transport',
  'rule.bot': 'Bot',
  'rule.group': 'Group',
  'rule.chat': 'Chat',
  'rule.sender': 'Sender',
  'rule.regexp': 'Regexp',
  'rule.assign': 'Assign',
  'rule.add': 'Add rule',
  'rule.defaultHint': 'A rule with no conditions is the axis default.',

  'link.title': 'Paste a message link',
  'link.hint': 'A link to any message in the chat fills the id in.',
  'link.apply': 'Fill in',
  'link.empty': 'The link is empty.',
  'link.invalid': 'This does not look like a link.',
  'link.notTelegram': 'Only Telegram links are understood.',
  'link.publicChannel': 'A public channel link has no numeric chat id.',

  'composer.assistant': 'Assistant',
  'composer.user': 'User',
  'composer.hint': 'Who answers in this session',

  'session.id': 'Session',
  'session.transport': 'Transport',
  'session.assistant': 'Assistant',
  'session.user': 'User',
  'session.rule': 'Rule',
  'session.manual': 'chosen by hand',

  'head.youAreTalkingTo': 'talking to'
};

export const ru = {
  'nav.title': 'Ассистенты',
  'tabs.assistants': 'Ассистенты',
  'tabs.users': 'Виртуальные пользователи',
  'tabs.rulesAssistants': 'Правила ассистентов',
  'tabs.rulesUsers': 'Правила пользователей',
  'tabs.sessions': 'Сессии',

  'common.save': 'Сохранить',
  'common.saving': 'Сохраняю…',
  'common.saved': 'Сохранено',
  'common.add': 'Добавить',
  'common.remove': 'Удалить',
  'common.up': 'Выше',
  'common.down': 'Ниже',
  'common.none': '— нет —',
  'common.empty': 'Пока пусто',
  'common.default': 'по умолчанию',
  'common.loading': 'Загружаю…',
  'common.error': 'Что-то пошло не так',

  'assistant.id': 'Идентификатор',
  'assistant.name': 'Имя',
  'assistant.icon': 'Иконка',
  'assistant.prompt': 'Промпт',
  'assistant.notes': 'Общие сведения',
  'assistant.memory': 'Что этот ассистент знает об этом пользователе',
  'assistant.new': 'Новый ассистент',

  'user.id': 'Идентификатор',
  'user.name': 'Имя',
  'user.prompt': 'Промпт',
  'user.facts': 'Факты о человеке',
  'user.permission': 'Режим доступа',
  'user.memory': 'Как этот пользователь хочет, чтобы ему отвечали',
  'user.new': 'Новый виртуальный пользователь',

  'rule.assignRequired': 'Выберите, кому назначает правило.',
  'rule.assignInvalid': 'В идентификаторе допустимы буквы, цифры, дефис и подчёркивание.',
  'rule.transportInvalid': 'Неизвестный транспорт.',
  'rule.regexpInvalid': 'Регулярное выражение не разбирается.',
  'rule.transport': 'Транспорт',
  'rule.bot': 'Бот',
  'rule.group': 'Группа',
  'rule.chat': 'Чат',
  'rule.sender': 'Отправитель',
  'rule.regexp': 'Регексп',
  'rule.assign': 'Назначить',
  'rule.add': 'Добавить правило',
  'rule.defaultHint': 'Правило без условий — это дефолт оси.',

  'link.title': 'Вставьте ссылку на сообщение',
  'link.hint': 'Ссылка на любое сообщение в чате заполнит идентификатор.',
  'link.apply': 'Заполнить',
  'link.empty': 'Ссылка пустая.',
  'link.invalid': 'Это не похоже на ссылку.',
  'link.notTelegram': 'Понимаю только ссылки Telegram.',
  'link.publicChannel': 'У публичного канала нет числового id чата.',

  'composer.assistant': 'Ассистент',
  'composer.user': 'Пользователь',
  'composer.hint': 'Кто отвечает в этой сессии',

  'session.id': 'Сессия',
  'session.transport': 'Транспорт',
  'session.assistant': 'Ассистент',
  'session.user': 'Пользователь',
  'session.rule': 'Правило',
  'session.manual': 'выбрано вручную',

  'head.youAreTalkingTo': 'говорит с'
};

export const zh = {
  'nav.title': '助手',
  'tabs.assistants': '助手',
  'tabs.users': '虚拟用户',
  'tabs.rulesAssistants': '助手规则',
  'tabs.rulesUsers': '用户规则',
  'tabs.sessions': '会话',

  'common.save': '保存',
  'common.saving': '保存中…',
  'common.saved': '已保存',
  'common.add': '添加',
  'common.remove': '删除',
  'common.up': '上移',
  'common.down': '下移',
  'common.none': '— 无 —',
  'common.empty': '暂无内容',
  'common.default': '默认',
  'common.loading': '加载中…',
  'common.error': '出了问题',

  'assistant.id': '标识',
  'assistant.name': '名称',
  'assistant.icon': '图标',
  'assistant.prompt': '提示词',
  'assistant.notes': '一般说明',
  'assistant.memory': '该助手对这个用户已知的内容',
  'assistant.new': '新助手',

  'user.id': '标识',
  'user.name': '名称',
  'user.prompt': '提示词',
  'user.facts': '关于此人的事实',
  'user.permission': '访问模式',
  'user.memory': '该用户希望这个助手如何回答',
  'user.new': '新虚拟用户',

  'rule.assignRequired': '请选择该规则分配给谁。',
  'rule.assignInvalid': '标识只能包含字母、数字、短横线和下划线。',
  'rule.transportInvalid': '未知传输方式。',
  'rule.regexpInvalid': '正则表达式无效。',
  'rule.transport': '传输',
  'rule.bot': '机器人',
  'rule.group': '群组',
  'rule.chat': '聊天',
  'rule.sender': '发送者',
  'rule.regexp': '正则',
  'rule.assign': '分配给',
  'rule.add': '添加规则',
  'rule.defaultHint': '没有条件的规则就是该轴的默认值。',

  'link.title': '粘贴消息链接',
  'link.hint': '聊天中任意消息的链接会自动填入标识。',
  'link.apply': '填入',
  'link.empty': '链接为空。',
  'link.invalid': '这看起来不像是链接。',
  'link.notTelegram': '只识别 Telegram 链接。',
  'link.publicChannel': '公开频道链接没有数字聊天标识。',

  'composer.assistant': '助手',
  'composer.user': '用户',
  'composer.hint': '此会话由谁回答',

  'session.id': '会话',
  'session.transport': '传输',
  'session.assistant': '助手',
  'session.user': '用户',
  'session.rule': '规则',
  'session.manual': '手动选择',

  'head.youAreTalkingTo': '正在与'
};

export const DICTIONARIES = Object.freeze({ en, ru, zh });
