// The only natives shared code may call, they must exist on both the client and the server.
// The client and server groups check the same calls against the real @citizenfx typings.
declare function GetConvarBool(varName: string, defaultValue: boolean): boolean;
declare function GetCurrentResourceName(): string;
