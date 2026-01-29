declare module "uWebSockets.js" {
	export interface HttpResponse {
		aborted: boolean;
	}
}

declare global {
	export interface Function {
		(...args: any[]): any;
	}
	export interface AsyncFunction extends Function {
		(...args: any[]): Promise<any>;
	}

	export const enum UserVip {
		gold = 3,
		diamond = 4
	}
	export interface UserInfo {
		readonly id: string;
		readonly uid: string;
		readonly bio: string | null;
		readonly vip: UserVip | null;
		readonly name: string;
		readonly email: string;
		readonly paycc: string | null;
		readonly paydesc: string | null;
		readonly secrets: string;
		readonly totpkey: string | null;
		readonly password: string | null;
	}

	export const enum GameType {
		html5 = "html5",
		flash = "flash",
		dos = "dos"
	}

	export interface GameInfo {
		readonly type: GameType;
		readonly date: number;
		readonly file: string;

		name: string;
		tags: string;
		desc: string;
		user?: string | nul;
		count?: number | nul;
		hidden?: boolean | nul;
	}

	export interface OrderInfo {
		readonly id: string;
		readonly pros: string[];
		readonly date: number;
		readonly state: number;
		readonly price: number;
		readonly seller: string;
		readonly address: string;
		readonly buyerEmail: string;
		readonly sellerEmail: string;
	}

	export interface MessageFile {
		readonly name: string;
		readonly type: string;
		readonly url: string;
	}
	export interface Message {
		readonly id: string;
		readonly msg: string;
		readonly uid?: string | nul;
		readonly vip?: number | nul;
		readonly user: string;
		readonly icon: string | Buffer;
		readonly files: MessageFile[];
	}

	export const enum NotifType {
		rawtext = 0,
		message = 1,
		mention = 2,
		mentionc = 3,
		addfriend = 4
	}

	export const enum SIOPath {
		noop = 255,

		// basic account operations
		login = 0,
		login2 = 10,
		register = 11,
		verifyemail = 17,
		verifyemail2 = 18,
		revokesecrets = 43,
		resetpassword = 21,
		resetpassword2 = 76,
		enabletwofactor = 44,
		verifytwofactor = 45,
		disabletwofactor = 46,
		userinfo = 1,
		userdata = 2,
		changeid = 3,
		changebio = 55,
		changename = 20,
		changeemail = 19,
		changeavatar = 4,
		changePassword = 9,

		// chat operations
		addfriend = 24,
		delfriend = 25,
		getfriends = 26,
		getchannels = 27,
		getcomments = 58,
		postcomment = 59,
		editcomment = 61,
		getmessages = 28,
		postmessage = 8,
		editmessage = 62,
		newdmchannel = 69,
		deldmchannel = 79,
		newgroupchat = 68,
		getgroupinfo = 73,
		getgroupusers = 72,
		kickgroupuser = 75,
		joingroupchat = 70,
		leavegroupchat = 71,
		changegroupname = 74,
		postFileMessage = 12,
		requestmessages = 7,
		requestchannels = 22,
		getnotifications = 60,
		clearnotifications = 81,

		// shop operations
		store = 48,
		addproduct = 49,
		getBOrders = 50,
		getSOrders = 51,
		cancelorder = 52,
		confirmorder = 53,
		updatepayment = 54,

		// ytproxy
		ytsearch = 40,
		ytstream = 63,
		ytchannel = 67,
		ytplaylist = 66,
		yttrending = 65,
		ytservices = 78,

		// misc operations
		like = 57,
		likes = 77,
		tunnel = 41,
		articles = 47,
		gamelist = 80,
		gameinfo = 56,
		uploadgame = 13,
		uploadgame2 = 64,
		editgameinfo = 23
	}
}
export { };