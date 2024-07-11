declare global {
	export type nul = null | void | undefined;

	export interface AsyncLock extends PromiseLike<void> {
		readonly locked: boolean;
		readonly lock: () => void;
		readonly unlock: () => void;
	}
	export interface AsyncLockConstructor {
		new(): AsyncLock;
		readonly prototype: AsyncLock;
	}

	export const enum UserVip {
		gold = 3,
		diamond = 4
	}
	export interface UserInfo {
		readonly id: string;
		readonly uid: string;
		readonly vip: UserVip | null;
		readonly name: string;
		readonly email: string;
		readonly secrets: string;
		readonly password: string | null;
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

	export const enum SIOPath {
		// basic account operations
		login = 0,
		login2 = 10,
		register = 11,
		validate = 16,
		verifyemail = 17,
		verifyemail2 = 18,
		resetpassword = 21,
		userinfo = 1,
		userdata = 2,
		changeid = 3,
		changename = 20,
		changeemail = 19,
		changeavatar = 4,
		changePassword = 9,

		// chat operations
		getdmchat = 27,
		addfriend = 24,
		getfriends = 26,
		getmessages = 28,
		postmessage = 8,
		postmessage2 = 25,
		postFileMessage = 12,
		requestchannels = 22,
		requestmessages = 7,

		// misc operations
		count = 14,
		getCount = 15,
		uploadGame = 13,
		editGameInfo = 23
	}
}
export { };