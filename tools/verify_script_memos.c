/* Read-only Scripts memo length audit. No original compiled Data is read. */
#include <mdbtools.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
static uint32_t le32(unsigned char *p) {return (uint32_t)p[0]|(uint32_t)p[1]<<8|(uint32_t)p[2]<<16|(uint32_t)p[3]<<24;}
int main(int argc,char **argv) {
 if(argc!=3)return 1;
 MdbHandle *db=mdb_open(argv[1],MDB_NOFLAGS); if(!db)return 2;
 mdb_set_bind_size(db,1048576);
 MdbTableDef *t=mdb_read_table_by_name(db,"Scripts",MDB_TABLE); if(!t)return 3;
 mdb_read_columns(t); int ni=-1,si=-1;
 for(unsigned i=0;i<t->num_cols;i++){MdbColumn *c=g_ptr_array_index(t->columns,i);if(!strcmp(c->name,"Name"))ni=i;if(!strcmp(c->name,"Source"))si=i;}
 if(ni<0||si<0)return 4;
 char name[1048576];int nl=0;mdb_bind_column(t,ni+1,name,&nl);mdb_rewind_table(t);
 unsigned n=0;
 while(mdb_fetch_row(t)){
  MdbColumn *c=g_ptr_array_index(t->columns,si);unsigned char *p=db->pg_buf+c->cur_value_start;
  uint32_t header=c->cur_value_len>=12?le32(p):0;
  printf("%u\t%s\t%d\t%u\t%u\n",n,name,c->cur_value_len,header&0x3fffffff,header>>30);
  char path[4096];snprintf(path,sizeof(path),"%s/%u.memo",argv[2],n++);
  FILE *out=fopen(path,"wb");if(!out)return 6;
  uint32_t ref=c->cur_value_len>=12?le32(p+4):0,mode=header>>30;
  size_t total=0;
  if(mode==2){total=c->cur_value_len-12;fwrite(p+12,1,total,out);}
  else if(c->cur_value_len){
   unsigned chunks=0;
   do{
    void *buf=NULL;int off=0;size_t len=0;
    if(++chunks>10000||mdb_find_pg_row(db,ref,&buf,&off,&len)<0||!buf)return 7;
    unsigned char *part=(unsigned char*)buf+off;
    if(mode==0){if(len<4)return 8;ref=le32(part);part+=4;len-=4;}else ref=0;
    if(fwrite(part,1,len,out)!=len)return 9;total+=len;
   }while(ref);
  }
  if(fclose(out)||total!=(header&0x3fffffff))return 10;
 }
 if(n!=t->num_rows)return 5; mdb_free_tabledef(t);mdb_close(db);return 0;
}
