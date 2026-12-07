import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { EntityManager, IsNull } from 'typeorm';

import { MailService } from '../mail/mail.service';
import { User } from './entities/user.entity';
import { UserToken, UserTokenPurpose } from './entities/user-token.entity';

const TTL_MS: Record<UserTokenPurpose, number> = {
  [UserTokenPurpose.INVITE]: 7 * 24 * 60 * 60 * 1000,
  [UserTokenPurpose.RESET]: 48 * 60 * 60 * 1000,
};

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export interface IssuedLink {
  url: string;
  expiresAt: Date;
  emailSent: boolean;
}

/** Single-use access links (invitation and admin-issued password reset). */
@Injectable()
export class AccessLinksService {
  private readonly appUrl: string;

  constructor(
    config: ConfigService,
    private readonly mail: MailService,
  ) {
    this.appUrl = (config.get<string>('APP_URL') || 'http://localhost:5173').replace(/\/+$/, '');
  }

  /**
   * Creates a new link for the user, revoking any previous unused one, inside the caller's
   * transaction. The e-mail is sent by `deliver` after the transaction commits.
   */
  async issue(manager: EntityManager, user: Pick<User, 'id'>, purpose: UserTokenPurpose) {
    const repo = manager.getRepository(UserToken);
    await repo.update(
      { userId: user.id, usedAt: IsNull(), revokedAt: IsNull() },
      { revokedAt: () => 'now()' },
    );
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TTL_MS[purpose]);
    await repo.insert({ userId: user.id, purpose, tokenHash: hashToken(token), expiresAt });
    return { token, url: `${this.appUrl}/acesso/${token}`, expiresAt, purpose };
  }

  async deliver(
    user: Pick<User, 'name' | 'email'>,
    link: { url: string; expiresAt: Date; purpose: UserTokenPurpose },
  ): Promise<IssuedLink> {
    const invite = link.purpose === UserTokenPurpose.INVITE;
    const days = Math.round(TTL_MS[link.purpose] / 86_400_000);
    const emailSent = await this.mail.send({
      to: user.email,
      subject: invite ? 'Seu acesso à Rollup' : 'Novo link de acesso à Rollup',
      text: [
        `Olá, ${user.name}.`,
        '',
        invite
          ? 'Você foi convidado(a) para a Rollup, a plataforma de controle do rollout de documentação.'
          : 'Um novo link de acesso foi gerado para a sua conta na Rollup.',
        'Para definir sua senha e entrar, abra o link abaixo:',
        '',
        link.url,
        '',
        `O link vale por ${days} dia(s) e só pode ser usado uma vez.`,
        'Se você não esperava este e-mail, ignore-o.',
      ].join('\n'),
    });
    return { url: link.url, expiresAt: link.expiresAt, emailSent };
  }
}
